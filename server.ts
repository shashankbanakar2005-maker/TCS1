import 'dotenv/config';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { getAssistantStatus, runAssistantChat } from './src/server/geminiAssistant.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_PORT = 3000;
const FASTAPI_HOST = '127.0.0.1';
const parsedFastApiPort = Number(process.env.FASTAPI_PORT || 8001);
const FASTAPI_PORT =
  Number.isInteger(parsedFastApiPort) &&
  parsedFastApiPort >= 1024 &&
  parsedFastApiPort <= 65535 &&
  parsedFastApiPort !== 8000 &&
  parsedFastApiPort !== APP_PORT
    ? parsedFastApiPort
    : 8001;

let fastapiProcess: ChildProcess | null = null;
let fastapiReady = false;
let startupPromise: Promise<boolean> | null = null;

function resolveUvicornBinary(): string | null {
  const candidates = [
    '/tmp/pmc-venv/bin/uvicorn',
    path.join(__dirname, 'backend', '.venv', 'bin', 'uvicorn'),
    '/usr/local/bin/uvicorn',
    '/usr/bin/uvicorn',
  ];
  for (const binPath of candidates) {
    if (fs.existsSync(binPath)) {
      return binPath;
    }
  }
  return null;
}

function checkFastApiHealth(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        hostname: FASTAPI_HOST,
        port: FASTAPI_PORT,
        path: '/api/health',
        method: 'GET',
        timeout: 800,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function ensureFastApiRunning(): Promise<boolean> {
  if (fastapiReady) {
    return Promise.resolve(true);
  }
  if (startupPromise) {
    return startupPromise;
  }

  startupPromise = (async () => {
    if (await checkFastApiHealth()) {
      fastapiReady = true;
      return true;
    }

    const uvicornBin = resolveUvicornBinary();
    if (!uvicornBin) {
      console.warn('[server] uvicorn not found; /api routes will return 503 until FastAPI is started.');
      return false;
    }

    if (!fastapiProcess) {
      const backendDir = path.join(__dirname, 'backend');
      fastapiProcess = spawn(
        uvicornBin,
        ['app.main:app', '--host', FASTAPI_HOST, '--port', String(FASTAPI_PORT)],
        {
          cwd: __dirname,
          env: {
            ...process.env,
            PYTHONPATH: backendDir,
            FASTAPI_PORT: String(FASTAPI_PORT),
            ALLOW_INMEMORY_MONGO_FALLBACK:
              process.env.NODE_ENV === 'production'
                ? (process.env.ALLOW_INMEMORY_MONGO_FALLBACK ?? 'false')
                : 'true',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );

      // Always drain stdout & stderr so child process pipes never block
      fastapiProcess.stdout?.on('data', () => {
        // intentionally drained
      });
      fastapiProcess.stderr?.on('data', (chunk: Buffer) => {
        const text = chunk.toString();
        for (const rawLine of text.split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.includes('INFO:')) {
            continue;
          }
          if (line.includes('WARNING:')) {
            console.log(`[fastapi] ${line}`);
          } else {
            console.error(`[fastapi] ${line}`);
          }
        }
      });

      fastapiProcess.on('exit', () => {
        fastapiProcess = null;
        fastapiReady = false;
        startupPromise = null;
      });
    }

    // Wait up to 20s for FastAPI + scikit-learn models to finish startup
    for (let i = 0; i < 65; i += 1) {
      if (await checkFastApiHealth()) {
        fastapiReady = true;
        console.log(`[server] FastAPI ML backend ready on http://${FASTAPI_HOST}:${FASTAPI_PORT}`);
        return true;
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    return false;
  })().finally(() => {
    if (!fastapiReady) {
      startupPromise = null;
    }
  });

  return startupPromise;
}

function shutdownFastApi(): void {
  if (fastapiProcess && !fastapiProcess.killed) {
    fastapiProcess.kill('SIGTERM');
    fastapiProcess = null;
  }
}

process.on('SIGINT', () => {
  shutdownFastApi();
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdownFastApi();
  process.exit(0);
});

async function startServer(): Promise<void> {
  // Begin FastAPI + ML model boot immediately in background without blocking port 3000 bind
  void ensureFastApiRunning();

  const app = express();

  // Server-side Gemini AI Maintenance Assistant routes (strictly before the raw FastAPI proxy)
  app.get('/api/assistant/status', (_req, res) => {
    res.json(getAssistantStatus());
  });

  app.post('/api/assistant/chat', express.json({ limit: '256kb' }), async (req, res) => {
    if (!fastapiReady) {
      await ensureFastApiRunning();
    }
    const result = await runAssistantChat(req.body, FASTAPI_HOST, FASTAPI_PORT);
    res.status(result.status).json(result.payload);
  });

  // Forward all remaining /api/* traffic directly to loopback FastAPI over raw http.request
  app.use('/api', async (req, res) => {
    if (!fastapiReady) {
      const ready = await ensureFastApiRunning();
      if (!ready) {
        if (!res.headersSent) {
          res.status(503).json({
            error: 'Backend Unavailable',
            message: 'FastAPI ML backend is starting or unavailable on local port.',
          });
        }
        return;
      }
    }

    const targetPath = `/api${req.url}`;
    const proxyHeaders: http.OutgoingHttpHeaders = { ...req.headers };
    proxyHeaders.host = `${FASTAPI_HOST}:${FASTAPI_PORT}`;

    const proxyReq = http.request(
      {
        hostname: FASTAPI_HOST,
        port: FASTAPI_PORT,
        path: targetPath,
        method: req.method,
        headers: proxyHeaders,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      }
    );

    proxyReq.on('error', () => {
      fastapiReady = false;
      if (!res.headersSent) {
        res.status(503).json({
          error: 'Backend Unavailable',
          message: 'FastAPI backend connection failed on local port.',
        });
      }
    });

    req.pipe(proxyReq, { end: true });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.join(__dirname, 'dist');
  const httpServer = http.createServer(app);

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(APP_PORT, '0.0.0.0', () => {
    console.log(`[server] Predictive Maintenance Copilot listening on http://0.0.0.0:${APP_PORT}`);
  });
}

void startServer();
