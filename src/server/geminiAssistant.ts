import http from 'node:http';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  buildAssistantSystemInstruction,
  buildGroundedContextDocument,
  validateChatPayload,
  type LiveFleetContextPayload,
  type LiveMlMetricsSnapshot,
} from './geminiContext.ts';

export const GEMINI_ASSISTANT_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedApiKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export function getAssistantStatus(): {
  configured: boolean;
  model: string;
} {
  return {
    configured: getGeminiClient() !== null,
    model: GEMINI_ASSISTANT_MODEL,
  };
}

function fetchLocalJson<T>(host: string, port: number, path: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: host,
        port,
        path,
        method: 'GET',
        timeout: 4500,
        headers: {
          Accept: 'application/json',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          if ((res.statusCode ?? 500) >= 400) {
            reject(new Error(`FastAPI ${path} returned HTTP ${res.statusCode}`));
            return;
          }
          try {
            resolve(JSON.parse(raw) as T);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout fetching ${path}`));
    });
    req.end();
  });
}

async function fetchLiveFleetContext(
  fastApiHost: string,
  fastApiPort: number
): Promise<LiveFleetContextPayload> {
  const [dashboard, mlMetrics] = await Promise.all([
    fetchLocalJson<LiveFleetContextPayload>(fastApiHost, fastApiPort, '/api/dashboard'),
    fetchLocalJson<LiveMlMetricsSnapshot>(fastApiHost, fastApiPort, '/api/ml/metrics').catch(
      () => null
    ),
  ]);
  return {
    ...dashboard,
    mlMetrics,
  };
}

interface GeminiErrorInfo {
  status: number;
  message: string;
  retryable: boolean;
}

function classifyGeminiError(err: unknown): GeminiErrorInfo {
  const rawMessage = err instanceof Error ? err.message : String(err);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 502,
      message:
        'Gemini API rejected the configured server API key. Please check your GEMINI_API_KEY in Settings > Secrets.',
      retryable: false,
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API quota limit reached right now. Please wait a moment and try again, or verify billing in Settings > Secrets.',
      retryable: false,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: `Configured Gemini model (${GEMINI_ASSISTANT_MODEL}) was not found by the API endpoint.`,
      retryable: false,
    };
  }
  if (
    lower.includes('unavailable') ||
    lower.includes('503') ||
    lower.includes('500') ||
    lower.includes('timeout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  ) {
    return {
      status: 503,
      message: 'Gemini API is temporarily busy. Please try sending your question again.',
      retryable: true,
    };
  }
  return {
    status: 502,
    message: `Gemini assistant request failed: ${rawMessage}`,
    retryable: false,
  };
}

async function generateWithRetry(
  client: GoogleGenAI,
  systemInstruction: string,
  contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>
): Promise<string> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await client.models.generateContent({
        model: GEMINI_ASSISTANT_MODEL,
        contents,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });
      const text = (response.text ?? '').trim();
      if (!text) {
        throw new Error('Gemini returned an empty response.');
      }
      return text;
    } catch (err) {
      lastError = err;
      const info = classifyGeminiError(err);
      if (!info.retryable || attempt === 2) {
        throw err;
      }
      const delayMs = 350 * 2 ** attempt;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export interface AssistantChatResponse {
  reply: string;
  model: string;
  generatedAt: string;
  groundedMachineId: string | null;
  groundedMachineCount: number;
  groundingSource: string;
}

export async function runAssistantChat(
  body: unknown,
  fastApiHost: string,
  fastApiPort: number
): Promise<{ status: number; payload: AssistantChatResponse | { error: string; message: string } }> {
  const validated = validateChatPayload(body);
  if (!validated.ok) {
    return {
      status: 400,
      payload: {
        error: 'Invalid Request',
        message: validated.error,
      },
    };
  }

  const client = getGeminiClient();
  if (!client) {
    return {
      status: 503,
      payload: {
        error: 'Gemini Not Configured',
        message:
          'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets (or your server .env file) to enable the AI Maintenance Copilot.',
      },
    };
  }

  let liveContext: LiveFleetContextPayload;
  try {
    liveContext = await fetchLiveFleetContext(fastApiHost, fastApiPort);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Unable to fetch live telemetry.';
    return {
      status: 503,
      payload: {
        error: 'Telemetry Backend Unavailable',
        message: `Cannot ground the AI assistant because the live FastAPI telemetry backend is unreachable (${detail}).`,
      },
    };
  }

  const { message, machineId, history, reportSummary } = validated.data;
  const groundedContext = buildGroundedContextDocument(liveContext, machineId, reportSummary);
  const systemInstruction = `${buildAssistantSystemInstruction()}\n\n${groundedContext}`;

  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  for (const turn of history) {
    contents.push({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: message }],
  });

  try {
    const reply = await generateWithRetry(client, systemInstruction, contents);
    const matchedMachine = machineId
      ? liveContext.machines.find((m) => m.id.toLowerCase() === machineId.toLowerCase())?.id ?? null
      : null;

    return {
      status: 200,
      payload: {
        reply,
        model: GEMINI_ASSISTANT_MODEL,
        generatedAt: new Date().toISOString(),
        groundedMachineId: matchedMachine,
        groundedMachineCount: liveContext.machines.length,
        groundingSource: liveContext.storageBackend
          ? `FastAPI ML + ${liveContext.storageBackend}`
          : 'FastAPI ML Backend',
      },
    };
  } catch (err) {
    const info = classifyGeminiError(err);
    return {
      status: info.status,
      payload: {
        error: 'Gemini Assistant Error',
        message: info.message,
      },
    };
  }
}
