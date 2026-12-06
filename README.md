# Predictive Maintenance Copilot

An industrial predictive maintenance platform that combines **real-time sensor monitoring**, **trained scikit-learn ML models (UCI AI4I 2020 dataset)**, **MongoDB persistence**, **FastAPI**, **React + Vite**, and a **server-side Gemini AI Maintenance Assistant**.

---

## Key Features

- **Fleet Health Dashboard**: Total, healthy, attention, and critical asset counts, 24-hour multi-sensor trend charts, and interactive alert acknowledgment.
- **Machine Monitoring**: Live machine telemetry table and detail inspector (temperature, vibration, pressure, rotational speed, operating hours) plus asset creation.
- **CSV & Excel Dataset Upload**: Client and server-side schema validation, row-level issue preview, and MongoDB merge/replace ingestion (`.csv`, `.xlsx`, `.xls`).
- **Trained ML Failure Prediction & Anomaly Detection**:
  - **Random Forest Classifier** trained on the 10,000-row UCI AI4I 2020 Predictive Maintenance Dataset (Air Temperature, Process Temperature, Rotational Speed, Torque, Tool Wear) predicting failure (`Yes`/`No`), exact probability, failure risk tier (`Low`/`Medium`/`High`), and failure category.
  - **Isolation Forest** anomaly detector identifying abnormal operating vectors.
  - **Live Single-Vector Inference** + fleet batch scoring + persistent prediction history + full evaluation metrics (accuracy, precision, recall, F1-score, ROC-AUC, confusion matrix, feature importances).
- **Root Cause Analysis**: Separates **probable contributing factors** from **confirmed causes** (requiring physical inspection), displaying abnormal sensor z-scores, physics checks, and field verification steps.
- **Maintenance Recommendations**: Prioritized action items (`Immediate`, `Scheduled`, `Preventive`) with downtime estimates, windows, preventive tips, and task progress tracking.
- **Gemini AI Maintenance Assistant (`AI Copilot`)**: Server-side `@google/genai` (`gemini-4-hydrogen`) chatbot grounded strictly in live sensor telemetry, ML predictions, Isolation Forest anomalies, root causes, maintenance plans, and configured reports. Never invents sensor values or claims predicted failures are confirmed.
- **Downloadable PDF Reports**: Configurable A4 engineering reports (`jsPDF` + `jspdf-autotable`) with one-click **"Explain Report with AI Copilot"** handoff.
- **Responsive Light & Dark Mode**: Built with Tailwind CSS and Lucide React icons for desktop and mobile viewports.

---

## Architecture Overview

```text
Browser (React + Vite + Tailwind + Recharts)
        │
        ▼  http://localhost:3000
Node.js / Express Server (server.ts)
  ├── GET  /api/assistant/status   ──► Server-side @google/genai (gemini-4-hydrogen)
  ├── POST /api/assistant/chat     ──► Fetches live telemetry from FastAPI, calls Gemini
  └── ALL  /api/*                  ──► Reverse-proxied to FastAPI on 127.0.0.1:8001
                                              │
                                              ▼
                               Python FastAPI + scikit-learn ML (backend/app/main.py)
                                 ├── Trained Joblib Models (backend/models/)
                                 └── MongoDB (PyMongo — Atlas or local mongod)
```

---

## Environment Variable Configuration

Never commit real `.env` files or API keys to version control. Copy the provided example files and populate secrets in your deployment environment.

### Root Application (`.env` from `.env.example`)

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Yes (for AI Copilot) | — | Google Gemini API key (kept strictly server-side). |
| `APP_URL` | Optional | `http://localhost:3000` | Public URL where the app is hosted. |
| `MONGODB_URI` | Yes (production) | `mongodb://localhost:27017` | MongoDB connection string (local or MongoDB Atlas SRV URI). |
| `MONGODB_DB_NAME` | Optional | `predictive_maintenance_copilot` | Target MongoDB database name (no spaces). |
| `CORS_ORIGINS` | Optional | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed frontend origins for FastAPI. |
| `API_HOST` | Optional | `0.0.0.0` | FastAPI bind host. |
| `FASTAPI_PORT` | Optional | `8001` | Port for the FastAPI ML service (avoid `3000` and `8000`). |
| `BACKEND_URL` | Optional | `http://127.0.0.1:8001` | Internal FastAPI base URL. |
| `ALLOW_INMEMORY_MONGO_FALLBACK` | Optional | `false` (prod) / `true` (dev) | Allows `mongomock` fallback in local development when `mongod` is offline. Keep `false` in production. |

### Backend Service (`backend/.env` from `backend/.env.example`)

Includes `MONGODB_URI`, `MONGODB_DB_NAME`, `API_HOST`, `FASTAPI_PORT`, `CORS_ORIGINS`, `MAX_UPLOAD_MB` (default `10`), and `ALLOW_INMEMORY_MONGO_FALLBACK`.

---

## MongoDB Configuration

### Option A: MongoDB Atlas (Recommended for Production)

1. Create a free or dedicated cluster in [MongoDB Atlas](https://www.mongodb.com/atlas).
2. Create a database user with `readWrite` privileges on `predictive_maintenance_copilot`.
3. Add your backend server egress IP (or VPC peering / Private Endpoint) under **Network Access**.
4. Copy the SRV connection string into your environment:
   ```bash
   MONGODB_URI="mongodb+srv://<username>:<password>@<cluster-host>/?retryWrites=true&w=majority"
   MONGODB_DB_NAME="predictive_maintenance_copilot"
   ALLOW_INMEMORY_MONGO_FALLBACK="false"
   ```

### Option B: Local MongoDB (Docker or Native)

```bash
docker run -d --name pmc-mongo -p 27017:27017 mongo:7
```

Then set:
```bash
MONGODB_URI="mongodb://localhost:27017"
MONGODB_DB_NAME="predictive_maintenance_copilot"
```

Collections created and indexed automatically on startup:
- `machines` (unique index on `id`)
- `predictions` (indexed on `machineId` + `evaluatedAt`)
- `alerts` (indexed on `machineId` + `severity`)

---

## Local Development Setup

### Prerequisites
- Node.js `>= 20` and npm
- Python `>= 3.10`
- MongoDB (local or Atlas; optional in dev when `ALLOW_INMEMORY_MONGO_FALLBACK=true`)

### 1. Install Frontend & Express Server Dependencies
```bash
npm install
```

### 2. Set Up Python Virtual Environment & Train ML Models
```bash
python3 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt

# Pre-trained models are included in backend/models/.
# To retrain from backend/data/ai4i2020.csv:
PYTHONPATH=backend python -m ml.train_models
```

### 3. Configure Environment Variables
```bash
cp .env.example .env
# Edit .env and set GEMINI_API_KEY and MONGODB_URI
```

### 4. Start the Full-Stack Application
```bash
npm run dev
```
This starts Express + Vite on `http://localhost:3000` and automatically launches the FastAPI ML backend on `http://127.0.0.1:8001`.

To run FastAPI standalone in a separate terminal:
```bash
PYTHONPATH=backend backend/.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```

---

## Deployment Instructions

### 1. Backend Deployment (FastAPI + scikit-learn ML)

Deploy the `backend/` service to **Google Cloud Run**, **Render**, **Railway**, or a VM/Docker host:

1. Ensure `backend/models/*.joblib` and `backend/models/model_metadata.json` are present (or run `PYTHONPATH=backend python -m ml.train_models` during the image build step).
2. Install Python dependencies:
   ```bash
   pip install --no-cache-dir -r backend/requirements.txt
   ```
3. Set production environment variables:
   - `MONGODB_URI` (MongoDB Atlas URI)
   - `MONGODB_DB_NAME=predictive_maintenance_copilot`
   - `ALLOW_INMEMORY_MONGO_FALLBACK=false`
   - `CORS_ORIGINS=https://your-frontend-domain.com`
   - `FASTAPI_PORT=8001` (or `$PORT` for PaaS hosts)
4. Start the production ASGI server:
   ```bash
   PYTHONPATH=backend uvicorn app.main:app --host 0.0.0.0 --port ${FASTAPI_PORT:-8001} --workers 2
   ```
5. Verify health check: `GET /api/health` should return `200 OK` with `"storageBackend": "mongodb"` and `"mlModelLoaded": true`.

### 2. Frontend & AI Server Deployment (React + Express + Gemini)

Because the Gemini AI Maintenance Assistant runs server-side (`server.ts`) to keep `GEMINI_API_KEY` private, deploy the built React SPA together with the Node.js Express server (e.g., **Cloud Run**, **Render Web Service**, **Fly.io**, or **Docker**):

1. Build the production frontend bundle:
   ```bash
   npm ci
   npm run build
   ```
2. Set production environment variables:
   - `NODE_ENV=production`
   - `GEMINI_API_KEY=<your-gemini-api-key>`
   - `FASTAPI_PORT=8001` (if co-located) or update `server.ts` upstream host to point to your deployed FastAPI URL
   - `MONGODB_URI` & `ALLOW_INMEMORY_MONGO_FALLBACK=false` (if co-located)
3. Start the production server:
   ```bash
   npm start
   ```
   (`npm start` runs `node server.ts` on port `3000`, serving `dist/` static assets, `/api/assistant/*` Gemini endpoints, and proxying `/api/*` to FastAPI.)

*(Optional Static Frontend Hosting)*: If hosting `dist/` separately on Vercel/Netlify, set `VITE_API_BASE_URL=https://your-api-server.com` during `npm run build` and point it at your deployed Express/FastAPI gateway.

---

## REST API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, MongoDB backend status, and ML model readiness |
| `GET` | `/api/dashboard` | Fleet KPI summary, machines, alerts, 24h sensor trend, ML predictions, RCA, maintenance |
| `GET` | `/api/machines` | List machines (optional `?status=healthy\|attention\|critical`) |
| `POST` | `/api/machines` | Create/register a machine with validated sensor readings |
| `POST` | `/api/upload` | Validate & ingest CSV/Excel sensor files (`mode=preview\|merge\|replace`) |
| `POST` | `/api/predict` | Run trained Random Forest + Isolation Forest batch predictions across fleet |
| `GET` | `/api/predictions` | Retrieve stored prediction history from MongoDB |
| `GET` | `/api/ml/metrics` | Return AI4I 2020 dataset stats, Random Forest metrics, confusion matrix, Isolation Forest metrics |
| `POST` | `/api/ml/predict-sensor` | Run live ML inference on a custom 5-feature sensor vector |
| `GET` | `/api/alerts` | List maintenance alerts |
| `PATCH` | `/api/alerts/{alert_id}/acknowledge` | Toggle alert acknowledgment status |
| `GET` | `/api/reports` | Fetch structured report payload (`?include_healthy=true\|false`) |
| `GET` | `/api/assistant/status` | Check server-side Gemini assistant configuration status |
| `POST` | `/api/assistant/chat` | Query Gemini (`gemini-4-hydrogen`) grounded in live telemetry & ML predictions |

---

## Running Tests & Verification

```bash
# TypeScript type-check & production Vite build
npm run lint
npm run build

# TypeScript unit tests (diagnostics engine + Gemini context grounding/validation)
npx tsx --test src/utils/diagnosticsEngine.test.ts src/server/geminiContext.test.ts

# Python FastAPI + ML pipeline integration tests
PYTHONPATH=backend backend/.venv/bin/pytest -v backend/tests/test_api.py backend/tests/test_ml_pipeline.py
```
