import { useMemo, useState } from 'react';
import { CheckCircle2, FileDown, FileText, Sparkles } from 'lucide-react';
import { fetchReportPayloadApi } from '../services/api';
import type {
  MachineTelemetry,
  MaintenanceRecommendation,
  PredictionRecord,
  ReportConfig,
  RootCauseEntry,
} from '../types/maintenance';
import { computeFleetSummary } from '../utils/diagnosticsEngine';
import { generateMaintenancePdfReport } from '../utils/pdfGenerator';

interface ReportsPageProps {
  machines: MachineTelemetry[];
  predictions: PredictionRecord[];
  rootCauses: RootCauseEntry[];
  recommendations: MaintenanceRecommendation[];
  backendConnected: boolean;
  onExplainReportWithAi: (config: ReportConfig) => void;
}

interface ExportHistoryItem {
  id: string;
  title: string;
  scope: ReportConfig['scope'];
  exportedAt: string;
  machineCount: number;
}

export function ReportsPage({
  machines,
  predictions,
  rootCauses,
  recommendations,
  backendConnected,
  onExplainReportWithAi,
}: ReportsPageProps) {
  const [config, setConfig] = useState<ReportConfig>({
    title: 'Plant Predictive Maintenance Fleet Report',
    scope: 'complete',
    includeHealthyMachines: true,
    includeSensorTables: true,
    includeRootCause: true,
    includeMaintenancePlan: true,
    preparedBy: 'Reliability Engineering Team',
    facilityName: 'North Industrial Manufacturing Plant',
  });

  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportHistory, setExportHistory] = useState<ExportHistoryItem[]>([]);

  const summary = useMemo(() => computeFleetSummary(machines), [machines]);

  const includedMachinesCount = config.includeHealthyMachines
    ? machines.length
    : machines.filter((m) => m.status !== 'healthy').length;

  const handleScopePreset = (scope: ReportConfig['scope']) => {
    if (scope === 'executive') {
      setConfig((prev) => ({
        ...prev,
        scope,
        title: 'Executive Fleet Health Summary',
        includeHealthyMachines: false,
        includeSensorTables: true,
        includeRootCause: false,
        includeMaintenancePlan: true,
      }));
    } else if (scope === 'diagnostics') {
      setConfig((prev) => ({
        ...prev,
        scope,
        title: 'Critical Sensor Diagnostics & Root Cause Report',
        includeHealthyMachines: false,
        includeSensorTables: true,
        includeRootCause: true,
        includeMaintenancePlan: false,
      }));
    } else if (scope === 'maintenance') {
      setConfig((prev) => ({
        ...prev,
        scope,
        title: 'Prioritized Maintenance Work Order Plan',
        includeHealthyMachines: false,
        includeSensorTables: false,
        includeRootCause: true,
        includeMaintenancePlan: true,
      }));
    } else {
      setConfig((prev) => ({
        ...prev,
        scope,
        title: 'Plant Predictive Maintenance Fleet Report',
        includeHealthyMachines: true,
        includeSensorTables: true,
        includeRootCause: true,
        includeMaintenancePlan: true,
      }));
    }
  };

  const handleGeneratePdf = async () => {
    setIsExporting(true);
    try {
      let reportMachines = machines;
      let reportPredictions = predictions;
      let reportRootCauses = rootCauses;
      let reportRecs = recommendations;

      if (backendConnected) {
        try {
          const fresh = await fetchReportPayloadApi(config.includeHealthyMachines);
          reportMachines = fresh.machines;
          reportPredictions = fresh.predictions;
          reportRootCauses = fresh.rootCauses;
          reportRecs = fresh.recommendations;
        } catch {
          // Fall back to current in-memory state if request fails
        }
      }

      generateMaintenancePdfReport({
        config,
        machines: reportMachines,
        predictions: reportPredictions,
        rootCauses: reportRootCauses,
        recommendations: reportRecs,
      });

      const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      setExportSuccess(`Generated and downloaded "${config.title || 'Maintenance Report'}".`);
      setExportHistory((prev) => [
        {
          id: `EXP-${Date.now()}`,
          title: config.title || 'Predictive Maintenance Report',
          scope: config.scope,
          exportedAt: timestamp,
          machineCount: includedMachinesCount,
        },
        ...prev,
      ]);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Maintenance & Reliability Reports
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Configure report sections, verify live fleet metrics, and export structured PDF engineering reports.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Report Builder Form */}
        <section className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Report Configuration
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Choose a preset template or customize included sections
            </p>
          </div>

          {/* Preset Selector */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Report Preset
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'complete', label: 'Complete Fleet' },
                  { id: 'executive', label: 'Executive Summary' },
                  { id: 'diagnostics', label: 'Diagnostics & RCA' },
                  { id: 'maintenance', label: 'Maintenance Plan' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleScopePreset(preset.id)}
                  className={`px-3 py-2 rounded-md border text-xs font-medium text-left transition-colors ${
                    config.scope === preset.id
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Text Inputs */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="report-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Report Title
              </label>
              <input
                id="report-title"
                type="text"
                value={config.title}
                onChange={(e) => setConfig((prev) => ({ ...prev, title: e.target.value }))}
                className="mt-1.5 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="facility-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Facility Name
                </label>
                <input
                  id="facility-name"
                  type="text"
                  value={config.facilityName}
                  onChange={(e) => setConfig((prev) => ({ ...prev, facilityName: e.target.value }))}
                  className="mt-1.5 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="prepared-by"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Prepared By
                </label>
                <input
                  id="prepared-by"
                  type="text"
                  value={config.preparedBy}
                  onChange={(e) => setConfig((prev) => ({ ...prev, preparedBy: e.target.value }))}
                  className="mt-1.5 w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Section Checkboxes */}
          <fieldset className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
            <legend className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Included Sections
            </legend>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeSensorTables}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, includeSensorTables: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>
                {backendConnected
                  ? 'Machine sensor telemetry, ML failure risk & anomaly table'
                  : 'Machine sensor telemetry & baseline risk table'}
              </span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeHealthyMachines}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, includeHealthyMachines: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Include healthy machines in telemetry table</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeRootCause}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, includeRootCause: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Root cause analysis & abnormal readings ({rootCauses.length})</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeMaintenancePlan}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, includeMaintenancePlan: e.target.checked }))
                }
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Maintenance action plan ({recommendations.length})</span>
            </label>
          </fieldset>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleGeneratePdf()}
              disabled={isExporting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              {isExporting ? 'Generating PDF...' : 'Download PDF Report'}
            </button>

            <button
              type="button"
              onClick={() => onExplainReportWithAi(config)}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium transition-colors"
            >
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              Explain Report with AI Copilot
            </button>
          </div>

          {exportSuccess ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-md border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{exportSuccess}</span>
            </div>
          ) : null}
        </section>

        {/* Live Document Preview & Export Log */}
        <div className="lg:col-span-7 space-y-6">
          <section
            aria-label="PDF report preview"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="bg-slate-900 text-white px-6 py-5">
              <p className="text-xs text-slate-400">PDF Preview · A4 Portrait</p>
              <h2 className="mt-1 text-lg font-bold tracking-tight">
                {config.title || 'Predictive Maintenance Fleet Report'}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                {config.facilityName || 'Primary Facility'} · Prepared by {config.preparedBy || 'Engineering'}
              </p>
            </div>

            <div className="p-6 space-y-6">
              {/* Preview KPI strip */}
              <div>
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  1. Fleet Health Summary
                </h3>
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Total</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {summary.total}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Healthy</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {summary.healthy}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Attention</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                      {summary.attention}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Critical</p>
                    <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-red-700 dark:text-red-400">
                      {summary.critical}
                    </p>
                  </div>
                </div>
              </div>

              {/* Included Sections Manifest */}
              <div className="space-y-3 text-xs">
                <h3 className="font-semibold text-slate-500 dark:text-slate-400">
                  Document Contents Outline
                </h3>
                <ul className="space-y-2 text-slate-700 dark:text-slate-300">
                  <li className="flex items-center justify-between gap-2">
                    <span>Diagnostic Method Transparency Disclaimer</span>
                    <span className="font-mono text-slate-500">Included</span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>
                      {backendConnected
                        ? 'Sensor Telemetry, ML Failure Risk & Anomaly Table'
                        : 'Sensor Telemetry & Baseline Risk Table'}
                    </span>
                    <span className="font-mono text-slate-500">
                      {config.includeSensorTables ? `${includedMachinesCount} assets` : 'Omitted'}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Root Cause Analysis Findings</span>
                    <span className="font-mono text-slate-500">
                      {config.includeRootCause ? `${rootCauses.length} findings` : 'Omitted'}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Prioritized Maintenance Action Plan</span>
                    <span className="font-mono text-slate-500">
                      {config.includeMaintenancePlan ? `${recommendations.length} tasks` : 'Omitted'}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Session Export History */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-400" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Session Export History
              </h2>
            </div>

            {exportHistory.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                No PDF reports generated in this session yet. Click “Download PDF Report” to export your first report.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {exportHistory.map((item) => (
                  <li key={item.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-slate-100">{item.title}</p>
                      <p className="text-slate-500 dark:text-slate-400 capitalize">
                        Scope: {item.scope} · {item.machineCount} machines
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {item.exportedAt}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
