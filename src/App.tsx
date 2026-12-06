import { useCallback, useEffect, useMemo, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { FLEET_SENSOR_TREND_24H, INITIAL_MACHINES } from './data/sampleData';
import { AssistantPage } from './pages/AssistantPage';
import { DashboardPage } from './pages/DashboardPage';
import { DataUploadPage } from './pages/DataUploadPage';
import { MachineMonitoringPage } from './pages/MachineMonitoringPage';
import { MaintenancePage } from './pages/MaintenancePage';
import { PredictionsPage } from './pages/PredictionsPage';
import { ReportsPage } from './pages/ReportsPage';
import { RootCauseAnalysisPage } from './pages/RootCauseAnalysisPage';
import {
  acknowledgeAlertApi,
  createMachineApi,
  fetchDashboard,
  fetchMlMetricsApi,
  fetchPredictionsApi,
  predictSensorVectorApi,
  runPredictionsApi,
  type AssistantReportContext,
  type CreateMachinePayload,
  type MLSensorPredictPayload,
} from './services/api';
import type {
  FleetAlert,
  MLModelMetrics,
  MLSensorPredictionResult,
  MachineStatus,
  MachineTelemetry,
  MaintenanceRecommendation,
  PageId,
  PredictionRecord,
  ReportConfig,
  RootCauseEntry,
  TaskProgressStatus,
  TimeSeriesPoint,
} from './types/maintenance';
import {
  DEFAULT_INDUSTRIAL_THRESHOLDS,
  deriveAlertsFromMachines,
  deriveBaselinePredictions,
  deriveMaintenanceRecommendations,
  deriveRootCauseAnalyses,
  evaluateMachineSensors,
} from './utils/diagnosticsEngine';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem('pmc-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  const [backendConnected, setBackendConnected] = useState(false);
  const [machines, setMachines] = useState<MachineTelemetry[]>(INITIAL_MACHINES);
  const [backendAlerts, setBackendAlerts] = useState<FleetAlert[] | null>(null);
  const [backendPredictions, setBackendPredictions] = useState<PredictionRecord[] | null>(null);
  const [backendRootCauses, setBackendRootCauses] = useState<RootCauseEntry[] | null>(null);
  const [backendRecommendations, setBackendRecommendations] = useState<
    MaintenanceRecommendation[] | null
  >(null);
  const [mlMetrics, setMlMetrics] = useState<MLModelMetrics | null>(null);
  const [sensorTrend24h, setSensorTrend24h] = useState<TimeSeriesPoint[]>(FLEET_SENSOR_TREND_24H);
  const [datasetSourceLabel, setDatasetSourceLabel] = useState('Sample Plant Fleet (12 assets)');
  const [isUsingUploadedData, setIsUsingUploadedData] = useState(false);
  const [isEvaluatingPredictions, setIsEvaluatingPredictions] = useState(false);

  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(
    INITIAL_MACHINES[0]?.id ?? null
  );
  const [monitoringStatusFilter, setMonitoringStatusFilter] = useState<MachineStatus | 'all'>('all');

  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<Record<string, boolean>>({});
  const [taskStatusOverrides, setTaskStatusOverrides] = useState<Record<string, TaskProgressStatus>>({});
  const [pendingAssistantPrompt, setPendingAssistantPrompt] = useState<string | null>(null);
  const [pendingReportSummary, setPendingReportSummary] = useState<AssistantReportContext | null>(
    null
  );

  const [predictionHistory, setPredictionHistory] = useState<PredictionRecord[]>(() =>
    deriveBaselinePredictions(INITIAL_MACHINES)
      .slice(0, 6)
      .map((item, idx) => ({
        ...item,
        id: `HIST-INIT-${idx}-${item.machineId}`,
      }))
  );

  // Sync `.dark` class on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('pmc-theme', theme);
    } catch {
      // Ignore storage failures in sandboxed frames
    }
  }, [theme]);

  // Hydrate fleet telemetry, trained ML predictions, metrics, root causes, and alerts from FastAPI + MongoDB
  const syncFromBackend = useCallback(async () => {
    try {
      const [dashboard, history, metrics] = await Promise.all([
        fetchDashboard(),
        fetchPredictionsApi(40),
        fetchMlMetricsApi(),
      ]);
      setMachines(dashboard.machines);
      setBackendAlerts(dashboard.alerts);
      setBackendPredictions(dashboard.predictions.length > 0 ? dashboard.predictions : null);
      setBackendRootCauses(dashboard.rootCauses);
      setBackendRecommendations(dashboard.recommendations);
      setMlMetrics(metrics);

      if (dashboard.sensorTrend24h.length > 0) {
        setSensorTrend24h(dashboard.sensorTrend24h);
      }
      if (history.length > 0) {
        setPredictionHistory(history);
      }
      setBackendConnected(true);
      setDatasetSourceLabel(`MongoDB Fleet (${dashboard.machines.length} assets)`);
      setIsUsingUploadedData(dashboard.machines.some((m) => m.source === 'uploaded'));
      setSelectedMachineId((prev) => {
        if (prev && dashboard.machines.some((m) => m.id === prev)) return prev;
        return dashboard.machines[0]?.id ?? null;
      });
    } catch {
      // Keep local deterministic mode intact when FastAPI server is offline
      setBackendConnected(false);
    }
  }, []);

  useEffect(() => {
    void syncFromBackend();
  }, [syncFromBackend]);

  // Derived fleet analytics (real ML outputs from FastAPI when connected; deterministic fallback offline)
  const alerts = useMemo(() => {
    if (backendConnected && backendAlerts) {
      return backendAlerts;
    }
    return deriveAlertsFromMachines(machines).map((alert) => ({
      ...alert,
      acknowledged: Boolean(acknowledgedAlertIds[alert.id]),
    }));
  }, [backendConnected, backendAlerts, machines, acknowledgedAlertIds]);

  const predictions = useMemo(() => {
    if (backendConnected && backendPredictions && backendPredictions.length > 0) {
      return backendPredictions;
    }
    return deriveBaselinePredictions(machines);
  }, [backendConnected, backendPredictions, machines]);

  const rootCauses = useMemo(() => {
    if (backendConnected && backendRootCauses) {
      return backendRootCauses;
    }
    return deriveRootCauseAnalyses(machines);
  }, [backendConnected, backendRootCauses, machines]);

  const recommendations = useMemo(() => {
    const sourceRecs =
      backendConnected && backendRecommendations
        ? backendRecommendations
        : deriveMaintenanceRecommendations(machines);
    return sourceRecs.map((rec) => ({
      ...rec,
      status: taskStatusOverrides[rec.id] ?? rec.status,
    }));
  }, [backendConnected, backendRecommendations, machines, taskStatusOverrides]);

  const criticalCount = useMemo(
    () => machines.filter((m) => m.status === 'critical').length,
    [machines]
  );

  const pendingMaintenanceCount = useMemo(
    () => recommendations.filter((r) => r.status !== 'completed').length,
    [recommendations]
  );

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    if (backendConnected) {
      try {
        const updated = await acknowledgeAlertApi(alertId);
        setBackendAlerts((prev) =>
          prev ? prev.map((a) => (a.id === updated.id ? updated : a)) : prev
        );
        return;
      } catch {
        // Fallback to local state toggle
      }
    }
    setAcknowledgedAlertIds((prev) => ({
      ...prev,
      [alertId]: !prev[alertId],
    }));
  };

  const handleAddMachine = async (payload: CreateMachinePayload) => {
    if (backendConnected) {
      const created = await createMachineApi(payload);
      await syncFromBackend();
      setSelectedMachineId(created.id);
      return;
    }

    const thresholds = {
      ...DEFAULT_INDUSTRIAL_THRESHOLDS,
      rpmNominal:
        payload.rotationalSpeed > 3200 ? 3600 : payload.rotationalSpeed < 900 ? 750 : 1800,
    };
    const evalRes = evaluateMachineSensors({
      temperature: payload.temperature,
      vibration: payload.vibration,
      pressure: payload.pressure,
      rotationalSpeed: payload.rotationalSpeed,
      thresholds,
    });
    const newDoc: MachineTelemetry = {
      id: payload.id,
      name: payload.name,
      type: payload.type,
      location: payload.location,
      temperature: Number(payload.temperature.toFixed(1)),
      vibration: Number(payload.vibration.toFixed(2)),
      pressure: Number(payload.pressure.toFixed(2)),
      rotationalSpeed: Math.round(payload.rotationalSpeed),
      operatingHours: payload.operatingHours ?? 0,
      lastMaintenanceDate: '2026-11-01',
      lastUpdated: 'Just added',
      status: evalRes.status,
      healthIndex: evalRes.healthIndex,
      thresholds,
      source: 'api',
    };
    setMachines((prev) => {
      const rest = prev.filter((m) => m.id !== newDoc.id);
      return [newDoc, ...rest];
    });
    setSelectedMachineId(newDoc.id);
  };

  const handleInspectMachine = (machineId: string) => {
    setSelectedMachineId(machineId);
    setMonitoringStatusFilter('all');
    setActivePage('monitoring');
  };

  const handleNavigateWithFilter = (page: PageId, statusFilter?: MachineStatus | 'all') => {
    if (statusFilter) {
      setMonitoringStatusFilter(statusFilter);
    }
    setActivePage(page);
  };

  const handleIngestMachines = (
    incoming: MachineTelemetry[],
    mode: 'merge' | 'replace',
    fileName: string
  ) => {
    setMachines((prev) => {
      if (mode === 'replace') {
        return incoming;
      }
      const byId = new Map(prev.map((m) => [m.id, m]));
      for (const item of incoming) {
        byId.set(item.id, item);
      }
      return Array.from(byId.values());
    });

    setIsUsingUploadedData(true);
    setDatasetSourceLabel(
      mode === 'replace'
        ? `${fileName} (${incoming.length} assets)`
        : `Sample + ${fileName}`
    );

    const timestamp = new Date().toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const newSnapshot = deriveBaselinePredictions(incoming)
      .slice(0, 4)
      .map((item, idx) => ({
        ...item,
        id: `HIST-UP-${Date.now()}-${idx}`,
        evaluatedAt: `${timestamp} (Upload)`,
      }));
    setPredictionHistory((prev) => [...newSnapshot, ...prev].slice(0, 20));

    if (incoming[0]) {
      setSelectedMachineId(incoming[0].id);
    }
  };

  const handleResetToSampleData = () => {
    setMachines(INITIAL_MACHINES);
    setBackendAlerts(null);
    setBackendPredictions(null);
    setBackendRootCauses(null);
    setBackendRecommendations(null);
    setIsUsingUploadedData(false);
    setDatasetSourceLabel('Sample Plant Fleet (12 assets)');
    setSelectedMachineId(INITIAL_MACHINES[0]?.id ?? null);
    setAcknowledgedAlertIds({});
    setTaskStatusOverrides({});
  };

  const handleRunFleetPrediction = async () => {
    setIsEvaluatingPredictions(true);
    try {
      if (backendConnected) {
        await runPredictionsApi();
        await syncFromBackend();
        return;
      }

      const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      const topRecords = predictions.slice(0, 3).map((item, idx) => ({
        ...item,
        id: `HIST-SNAP-${Date.now()}-${idx}`,
        evaluatedAt: timestamp,
      }));
      setPredictionHistory((prev) => [...topRecords, ...prev].slice(0, 24));
    } finally {
      setIsEvaluatingPredictions(false);
    }
  };

  const handlePredictSensorVector = async (
    payload: MLSensorPredictPayload
  ): Promise<MLSensorPredictionResult> => {
    const result = await predictSensorVectorApi(payload);
    if (payload.persistHistory) {
      await syncFromBackend();
    }
    return result;
  };

  const handleUpdateTaskStatus = (taskId: string, nextStatus: TaskProgressStatus) => {
    setTaskStatusOverrides((prev) => ({
      ...prev,
      [taskId]: nextStatus,
    }));
  };

  const handleExplainReportWithAi = (reportConfig: ReportConfig) => {
    setPendingReportSummary({
      title: reportConfig.title,
      scope: reportConfig.scope,
      facilityName: reportConfig.facilityName,
      preparedBy: reportConfig.preparedBy,
      includeHealthyMachines: reportConfig.includeHealthyMachines,
      includeSensorTables: reportConfig.includeSensorTables,
      includeRootCause: reportConfig.includeRootCause,
      includeMaintenancePlan: reportConfig.includeMaintenancePlan,
    });
    setPendingAssistantPrompt(
      `Please explain the "${reportConfig.title || 'Plant Predictive Maintenance Fleet Report'}" (${reportConfig.scope} scope) in clear language for our engineering and operations team. Highlight the key ML failure predictions, abnormal sensor anomalies, probable vs confirmed root causes, and top maintenance priorities.`
    );
    setActivePage('assistant');
  };

  const handleConsumePendingPrompt = useCallback(() => {
    setPendingAssistantPrompt(null);
    setPendingReportSummary(null);
  }, []);

  return (
    <LayoutShell
      activePage={activePage}
      onNavigate={setActivePage}
      theme={theme}
      onToggleTheme={handleToggleTheme}
      criticalCount={criticalCount}
      pendingMaintenanceCount={pendingMaintenanceCount}
      datasetSourceLabel={datasetSourceLabel}
      backendConnected={backendConnected}
    >
      {activePage === 'dashboard' && (
        <DashboardPage
          machines={machines}
          alerts={alerts}
          sensorTrend24h={sensorTrend24h}
          theme={theme}
          onAcknowledgeAlert={(id) => void handleAcknowledgeAlert(id)}
          onInspectMachine={handleInspectMachine}
          onNavigateWithFilter={handleNavigateWithFilter}
        />
      )}

      {activePage === 'monitoring' && (
        <MachineMonitoringPage
          machines={machines}
          selectedMachineId={selectedMachineId}
          statusFilter={monitoringStatusFilter}
          theme={theme}
          onSelectMachine={setSelectedMachineId}
          onStatusFilterChange={setMonitoringStatusFilter}
          onAddMachine={handleAddMachine}
          onNavigate={setActivePage}
        />
      )}

      {activePage === 'upload' && (
        <DataUploadPage
          isUsingUploadedData={isUsingUploadedData}
          backendConnected={backendConnected}
          onIngestMachines={handleIngestMachines}
          onSyncFromBackend={syncFromBackend}
          onResetToSampleData={handleResetToSampleData}
        />
      )}

      {activePage === 'predictions' && (
        <PredictionsPage
          predictions={predictions}
          predictionHistory={predictionHistory}
          mlMetrics={mlMetrics}
          theme={theme}
          backendConnected={backendConnected}
          isEvaluating={isEvaluatingPredictions}
          onRunBaselineSnapshot={() => void handleRunFleetPrediction()}
          onPredictSensorVector={handlePredictSensorVector}
          onInspectMachine={handleInspectMachine}
        />
      )}

      {activePage === 'rca' && (
        <RootCauseAnalysisPage
          rootCauses={rootCauses}
          selectedMachineId={selectedMachineId}
          backendConnected={backendConnected}
          onSelectMachine={setSelectedMachineId}
          onNavigate={setActivePage}
        />
      )}

      {activePage === 'maintenance' && (
        <MaintenancePage
          recommendations={recommendations}
          onUpdateTaskStatus={handleUpdateTaskStatus}
          onInspectMachine={handleInspectMachine}
        />
      )}

      {activePage === 'assistant' && (
        <AssistantPage
          machines={machines}
          predictions={predictions}
          alerts={alerts}
          rootCauses={rootCauses}
          recommendations={recommendations}
          mlMetrics={mlMetrics}
          selectedMachineId={selectedMachineId}
          onSelectMachine={setSelectedMachineId}
          backendConnected={backendConnected}
          pendingPrompt={pendingAssistantPrompt}
          pendingReportSummary={pendingReportSummary}
          onConsumePendingPrompt={handleConsumePendingPrompt}
        />
      )}

      {activePage === 'reports' && (
        <ReportsPage
          machines={machines}
          predictions={predictions}
          rootCauses={rootCauses}
          recommendations={recommendations}
          backendConnected={backendConnected}
          onExplainReportWithAi={handleExplainReportWithAi}
        />
      )}
    </LayoutShell>
  );
}
