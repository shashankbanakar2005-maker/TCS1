import type {
  FleetAlert,
  MLModelMetrics,
  MLSensorPredictionResult,
  MachineStatus,
  MachineTelemetry,
  MaintenanceRecommendation,
  ParsedDatasetResult,
  PredictionRecord,
  RootCauseEntry,
  TimeSeriesPoint,
} from '../types/maintenance';
import type { FleetSummary } from '../utils/diagnosticsEngine';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export interface DashboardApiResponse {
  summary: FleetSummary;
  machines: MachineTelemetry[];
  alerts: FleetAlert[];
  sensorTrend24h: TimeSeriesPoint[];
  predictions: PredictionRecord[];
  rootCauses: RootCauseEntry[];
  recommendations: MaintenanceRecommendation[];
  mlModelVersion?: string | null;
  storageBackend: string;
}

export interface CreateMachinePayload {
  id: string;
  name: string;
  type: string;
  location: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rotationalSpeed: number;
  operatingHours?: number;
}

export interface MLSensorPredictPayload {
  airTemperatureK: number;
  processTemperatureK: number;
  rotationalSpeedRpm: number;
  torqueNm: number;
  toolWearMin: number;
  machineId?: string;
  machineName?: string;
  persistHistory?: boolean;
}

export interface PredictApiResponse {
  evaluatedCount: number;
  assessmentMode: 'ml_random_forest' | 'rule_baseline';
  predictions: PredictionRecord[];
  alertsGenerated: number;
}

export interface UploadApiResponse extends ParsedDatasetResult {
  persisted: boolean;
  ingestMode: 'preview' | 'merge' | 'replace';
}

export interface ReportApiResponse {
  generatedAt: string;
  summary: FleetSummary;
  machines: MachineTelemetry[];
  predictions: PredictionRecord[];
  rootCauses: RootCauseEntry[];
  recommendations: MaintenanceRecommendation[];
  alerts: FleetAlert[];
  diagnosticNote: string;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed with status ${res.status}`;
    try {
      const errBody = (await res.json()) as {
        message?: string;
        detail?: string;
        details?: Array<{ field: string; message: string }>;
      };
      if (errBody.details && errBody.details.length > 0) {
        message = errBody.details.map((d) => `${d.field}: ${d.message}`).join('; ');
      } else if (errBody.message) {
        message = errBody.message;
      } else if (errBody.detail) {
        message = errBody.detail;
      }
    } catch {
      // Keep default status message
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export function fetchDashboard(): Promise<DashboardApiResponse> {
  return apiRequest<DashboardApiResponse>('/api/dashboard');
}

export function fetchMlMetricsApi(): Promise<MLModelMetrics> {
  return apiRequest<MLModelMetrics>('/api/ml/metrics');
}

export function predictSensorVectorApi(
  payload: MLSensorPredictPayload
): Promise<MLSensorPredictionResult> {
  return apiRequest<MLSensorPredictionResult>('/api/ml/predict-sensor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function fetchMachines(status?: MachineStatus): Promise<MachineTelemetry[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiRequest<MachineTelemetry[]>(`/api/machines${qs}`);
}

export function createMachineApi(payload: CreateMachinePayload): Promise<MachineTelemetry> {
  return apiRequest<MachineTelemetry>('/api/machines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function uploadDatasetApi(
  file: File | Blob,
  fileName: string,
  mode: 'preview' | 'merge' | 'replace' = 'preview'
): Promise<UploadApiResponse> {
  const formData = new FormData();
  formData.append('file', file, fileName);
  formData.append('mode', mode);
  return apiRequest<UploadApiResponse>('/api/upload', {
    method: 'POST',
    body: formData,
  });
}

export function runPredictionsApi(machineIds?: string[]): Promise<PredictApiResponse> {
  return apiRequest<PredictApiResponse>('/api/predict', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      machineIds: machineIds && machineIds.length > 0 ? machineIds : null,
      persistHistory: true,
    }),
  });
}

export function fetchPredictionsApi(limit = 50): Promise<PredictionRecord[]> {
  return apiRequest<PredictionRecord[]>(`/api/predictions?limit=${limit}`);
}

export function fetchAlertsApi(): Promise<FleetAlert[]> {
  return apiRequest<FleetAlert[]>('/api/alerts');
}

export function acknowledgeAlertApi(alertId: string): Promise<FleetAlert> {
  return apiRequest<FleetAlert>(`/api/alerts/${encodeURIComponent(alertId)}/acknowledge`, {
    method: 'PATCH',
  });
}

export function fetchReportPayloadApi(includeHealthy: boolean): Promise<ReportApiResponse> {
  return apiRequest<ReportApiResponse>(
    `/api/reports?include_healthy=${includeHealthy ? 'true' : 'false'}`
  );
}

export interface AssistantStatusResponse {
  configured: boolean;
  model: string;
}

export interface AssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantReportContext {
  title?: string;
  scope?: string;
  facilityName?: string;
  preparedBy?: string;
  includeHealthyMachines?: boolean;
  includeSensorTables?: boolean;
  includeRootCause?: boolean;
  includeMaintenancePlan?: boolean;
}

export interface AssistantChatPayload {
  message: string;
  machineId?: string | null;
  history?: AssistantChatTurn[];
  reportSummary?: AssistantReportContext | null;
}

export interface AssistantChatApiResponse {
  reply: string;
  model: string;
  generatedAt: string;
  groundedMachineId: string | null;
  groundedMachineCount: number;
  groundingSource: string;
}

export function fetchAssistantStatusApi(): Promise<AssistantStatusResponse> {
  return apiRequest<AssistantStatusResponse>('/api/assistant/status');
}

export function sendAssistantMessageApi(
  payload: AssistantChatPayload
): Promise<AssistantChatApiResponse> {
  return apiRequest<AssistantChatApiResponse>('/api/assistant/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}
