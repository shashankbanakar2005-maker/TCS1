import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Wrench } from 'lucide-react';
import { BackendNotice } from '../components/BackendNotice';
import { MachineStatusText } from '../components/StatusIndicator';
import type { PageId, RootCauseEntry } from '../types/maintenance';

interface RootCauseAnalysisPageProps {
  rootCauses: RootCauseEntry[];
  selectedMachineId: string | null;
  backendConnected: boolean;
  onSelectMachine: (machineId: string) => void;
  onNavigate: (page: PageId) => void;
}

export function RootCauseAnalysisPage({
  rootCauses,
  selectedMachineId,
  backendConnected,
  onSelectMachine,
  onNavigate,
}: RootCauseAnalysisPageProps) {
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(selectedMachineId);

  const activeEntry = useMemo(() => {
    const targetId = localSelectedId ?? selectedMachineId;
    if (targetId) {
      const match = rootCauses.find((r) => r.machineId === targetId);
      if (match) return match;
    }
    return rootCauses[0] ?? null;
  }, [rootCauses, localSelectedId, selectedMachineId]);

  const handleChoose = (machineId: string) => {
    setLocalSelectedId(machineId);
    onSelectMachine(machineId);
  };

  const probableList =
    activeEntry?.probableCauses && activeEntry.probableCauses.length > 0
      ? activeEntry.probableCauses
      : activeEntry?.possibleCauses ?? [];
  const confirmedList = activeEntry?.confirmedCauses ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Root Cause Analysis
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Analyse abnormal sensor readings, Isolation Forest anomalies, and Random Forest feature contributors—clearly separating probable factors from physically confirmed causes.
        </p>
      </div>

      <BackendNotice
        title={
          backendConnected
            ? 'ML Feature Attribution & Sensor Diagnostics Active — Probable vs Confirmed Separation'
            : 'Deterministic Mechanical Diagnostics — Local Sample Mode'
        }
        description="Automated diagnostics identify probable contributing factors based on trained AI4I 2020 Random Forest weights, Isolation Forest anomaly scores, and sensor excursions. No cause is marked confirmed until verified physically by maintenance engineers."
      />

      {rootCauses.length === 0 ? (
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-14 text-center">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-50">
            No Abnormal Conditions Detected
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Every machine in the active dataset is operating within nominal sensor and ML anomaly envelopes. Upload new telemetry on Data Upload to analyze additional logs.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Flagged Assets Selector */}
          <aside
            aria-label="Flagged assets for root cause analysis"
            className="lg:col-span-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                Flagged Machines ({rootCauses.length})
              </h2>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {rootCauses.map((entry) => {
                const isSelected = activeEntry?.machineId === entry.machineId;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => handleChoose(entry.machineId)}
                    className={`w-full text-left px-5 py-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {entry.machineId}
                      </span>
                      <MachineStatusText status={entry.status} />
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-200">
                      {entry.machineName}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {entry.primarySuspect}
                    </p>
                    {typeof entry.failureProbability === 'number' ? (
                      <div className="mt-2 flex items-center gap-3 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        <span>RF Prob: {entry.failureProbability.toFixed(1)}%</span>
                        {entry.anomalyDetected ? (
                          <span className="text-amber-700 dark:text-amber-400 font-sans font-medium">
                            IsoForest Anomaly
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Detailed Root Cause Diagnostic View */}
          {activeEntry ? (
            <section className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
              {/* Asset Summary Header */}
              <div className="p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {activeEntry.machineId}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeEntry.machineType}</span>
                    {typeof activeEntry.failureProbability === 'number' ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          Failure Prob: {activeEntry.failureProbability.toFixed(1)}% ({activeEntry.mlRiskLabel ?? 'Evaluated'})
                        </span>
                      </>
                    ) : null}
                    {activeEntry.anomalyDetected ? (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                          Isolation Forest Anomaly
                          {typeof activeEntry.anomalyScore === 'number'
                            ? ` (${activeEntry.anomalyScore.toFixed(3)})`
                            : ''}
                        </span>
                      </>
                    ) : null}
                  </div>
                  <h2 className="mt-1 text-lg font-semibold text-slate-900 dark:text-slate-50">
                    {activeEntry.primarySuspect}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Asset: {activeEntry.machineName}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <MachineStatusText status={activeEntry.status} />
                  <button
                    type="button"
                    onClick={() => onNavigate('maintenance')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium whitespace-nowrap"
                  >
                    <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                    View Action Plan
                  </button>
                </div>
              </div>

              {/* AI4I ML Feature Deviations (when available) */}
              {activeEntry.abnormalFeatures && activeEntry.abnormalFeatures.length > 0 ? (
                <div className="p-6">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    Abnormal ML Model Features (AI4I 2020 Distribution Analysis)
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pr-3">AI4I Feature</th>
                          <th className="py-2.5 px-3 text-right">Observed</th>
                          <th className="py-2.5 px-3 text-right">Train 5th–95th</th>
                          <th className="py-2.5 px-3 text-right">Z-Score</th>
                          <th className="py-2.5 pl-3 text-right">RF Weight</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {activeEntry.abnormalFeatures.map((feat) => (
                          <tr key={feat.feature}>
                            <td className="py-3 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {feat.feature}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                              {feat.value} {feat.unit}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {feat.trainingRange}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                              {feat.zScore >= 0 ? '+' : ''}
                              {feat.zScore.toFixed(2)}σ
                            </td>
                            <td className="py-3 pl-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                              {feat.modelImportancePercent.toFixed(1)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Abnormal Shop-Floor Sensor Readings Table */}
              {activeEntry.abnormalSensors.length > 0 ? (
                <div className="p-6">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    Abnormal Plant Sensor Readings
                  </h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pr-3">Sensor Channel</th>
                          <th className="py-2.5 px-3 text-right">Measured Value</th>
                          <th className="py-2.5 px-3 text-right">Nominal Envelope</th>
                          <th className="py-2.5 px-3 text-right">Excursion</th>
                          <th className="py-2.5 pl-3 text-right">Severity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                        {activeEntry.abnormalSensors.map((sensor) => (
                          <tr key={sensor.parameter}>
                            <td className="py-3 pr-3 font-medium text-slate-900 dark:text-slate-100">
                              {sensor.parameter}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-50">
                              {sensor.currentValue} {sensor.unit}
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              {sensor.nominalRange}
                            </td>
                            <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                              +{sensor.deviationPercent}%
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <MachineStatusText status={sensor.severity} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Engineering & Model Explanation */}
              <div className="p-6">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  Explanation of Detected Condition
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {activeEntry.engineeringExplanation}
                </p>
              </div>

              {/* Explicit Distinction: Probable Contributing Factors vs Confirmed Causes */}
              <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    Probable Contributing Factors (Inferred)
                  </h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Ranked hypotheses from Random Forest feature weights & abnormal sensor telemetry
                  </p>
                  <ol className="mt-3 space-y-2.5 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                    {probableList.map((cause, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {cause}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="space-y-4">
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-4">
                    <div className="flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                        Confirmed Root Causes ({confirmedList.length})
                      </h3>
                    </div>
                    {confirmedList.length === 0 ? (
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {activeEntry.confirmationNote ??
                          'No root cause is confirmed remotely. Physical technician inspection and measurement verification are required before marking a cause as confirmed.'}
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc list-inside">
                        {confirmedList.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                      Field Verification Steps to Confirm
                    </h3>
                    <ol className="mt-2.5 space-y-2 text-sm text-slate-700 dark:text-slate-300 list-decimal list-inside">
                      {activeEntry.verificationSteps.map((step, idx) => (
                        <li key={idx} className="leading-relaxed">
                          {step}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
