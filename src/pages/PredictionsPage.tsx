import { useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BackendNotice } from '../components/BackendNotice';
import { MetricCard } from '../components/MetricCard';
import { PriorityText } from '../components/StatusIndicator';
import type { MLSensorPredictPayload } from '../services/api';
import type {
  MLModelMetrics,
  MLRiskLabel,
  MLSensorPredictionResult,
  PredictionRecord,
} from '../types/maintenance';

interface PredictionsPageProps {
  predictions: PredictionRecord[];
  predictionHistory: PredictionRecord[];
  mlMetrics: MLModelMetrics | null;
  theme: 'light' | 'dark';
  backendConnected: boolean;
  isEvaluating: boolean;
  onRunBaselineSnapshot: () => void;
  onPredictSensorVector: (payload: MLSensorPredictPayload) => Promise<MLSensorPredictionResult>;
  onInspectMachine: (machineId: string) => void;
}

const SENSOR_PRESETS: Array<{
  id: string;
  label: string;
  values: {
    airTemperatureK: string;
    processTemperatureK: string;
    rotationalSpeedRpm: string;
    torqueNm: string;
    toolWearMin: string;
    machineName: string;
  };
}> = [
  {
    id: 'nominal',
    label: 'Nominal Run',
    values: {
      airTemperatureK: '298.8',
      processTemperatureK: '309.4',
      rotationalSpeedRpm: '1550',
      torqueNm: '37.5',
      toolWearMin: '54',
      machineName: 'Nominal Spindle Sample',
    },
  },
  {
    id: 'hdf',
    label: 'Heat Dissipation Fault',
    values: {
      airTemperatureK: '303.4',
      processTemperatureK: '311.2',
      rotationalSpeedRpm: '1320',
      torqueNm: '54.2',
      toolWearMin: '142',
      machineName: 'Thermal Overload Sample',
    },
  },
  {
    id: 'osf',
    label: 'Tool Overstrain Fault',
    values: {
      airTemperatureK: '302.6',
      processTemperatureK: '310.8',
      rotationalSpeedRpm: '1245',
      torqueNm: '68.4',
      toolWearMin: '232',
      machineName: 'Overstrain Spindle Sample',
    },
  },
];

function resolveRiskLabel(pred: PredictionRecord): MLRiskLabel {
  if (pred.mlRiskLabel) return pred.mlRiskLabel;
  if (pred.riskLevel === 'critical' || pred.riskLevel === 'high') return 'High';
  if (pred.riskLevel === 'moderate') return 'Medium';
  return 'Low';
}

function RiskTierInline({ label }: { label: MLRiskLabel }) {
  const styles: Record<MLRiskLabel, { dot: string; text: string }> = {
    High: { dot: 'bg-red-600', text: 'text-red-700 dark:text-red-400' },
    Medium: { dot: 'bg-amber-600', text: 'text-amber-700 dark:text-amber-400' },
    Low: { dot: 'bg-emerald-600', text: 'text-emerald-700 dark:text-emerald-400' },
  };
  const cfg = styles[label];
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${cfg.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {label} Risk
    </span>
  );
}

export function PredictionsPage({
  predictions,
  predictionHistory,
  mlMetrics,
  theme,
  backendConnected,
  isEvaluating,
  onRunBaselineSnapshot,
  onPredictSensorVector,
  onInspectMachine,
}: PredictionsPageProps) {
  const [riskFilter, setRiskFilter] = useState<'all' | MLRiskLabel>('all');

  // Interactive AI4I Sensor Inference Form State
  const [airTemp, setAirTemp] = useState('302.6');
  const [processTemp, setProcessTemp] = useState('310.8');
  const [rpm, setRpm] = useState('1245');
  const [torque, setTorque] = useState('68.4');
  const [toolWear, setToolWear] = useState('232');
  const [machineName, setMachineName] = useState('Overstrain Spindle Sample');
  const [persistLive, setPersistLive] = useState(true);
  const [isPredictingLive, setIsPredictingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveResult, setLiveResult] = useState<MLSensorPredictionResult | null>(null);

  const filteredPredictions = useMemo(() => {
    if (riskFilter === 'all') return predictions;
    return predictions.filter((p) => resolveRiskLabel(p) === riskFilter);
  }, [predictions, riskFilter]);

  const riskDistribution = useMemo(() => {
    const counts: Record<MLRiskLabel, number> = { High: 0, Medium: 0, Low: 0 };
    for (const p of predictions) {
      counts[resolveRiskLabel(p)] += 1;
    }
    return [
      { level: 'High Risk', count: counts.High, fill: '#DC2626' },
      { level: 'Medium Risk', count: counts.Medium, fill: '#D97706' },
      { level: 'Low Risk', count: counts.Low, fill: '#16A34A' },
    ];
  }, [predictions]);

  const featureImportanceChartData = useMemo(() => {
    if (!mlMetrics) return [];
    return mlMetrics.failureModel.featureImportances.map((item) => ({
      name: item.feature.replace(/\s*\[.*?\]/, ''),
      importance: item.importancePercent,
    }));
  }, [mlMetrics]);

  const applyPreset = (presetId: string) => {
    const found = SENSOR_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setAirTemp(found.values.airTemperatureK);
    setProcessTemp(found.values.processTemperatureK);
    setRpm(found.values.rotationalSpeedRpm);
    setTorque(found.values.torqueNm);
    setToolWear(found.values.toolWearMin);
    setMachineName(found.values.machineName);
    setLiveError(null);
  };

  const handleLivePredictSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLiveError(null);

    const parsedAir = Number(airTemp);
    const parsedProc = Number(processTemp);
    const parsedRpm = Number(rpm);
    const parsedTorque = Number(torque);
    const parsedWear = Number(toolWear);

    if (
      !Number.isFinite(parsedAir) ||
      !Number.isFinite(parsedProc) ||
      !Number.isFinite(parsedRpm) ||
      !Number.isFinite(parsedTorque) ||
      !Number.isFinite(parsedWear)
    ) {
      setLiveError('All five AI4I sensor inputs must be valid numbers.');
      return;
    }

    setIsPredictingLive(true);
    try {
      const response = await onPredictSensorVector({
        airTemperatureK: parsedAir,
        processTemperatureK: parsedProc,
        rotationalSpeedRpm: parsedRpm,
        torqueNm: parsedTorque,
        toolWearMin: parsedWear,
        machineId: 'AI4I-LIVE',
        machineName: machineName.trim() || 'Live AI4I Sensor Test',
        persistHistory: persistLive,
      });
      setLiveResult(response);
    } catch (err) {
      setLiveError(
        err instanceof Error ? err.message : 'Unable to execute ML prediction request.'
      );
    } finally {
      setIsPredictingLive(false);
    }
  };

  const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tickColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const tooltipBg = theme === 'dark' ? '#0F172A' : '#FFFFFF';
  const tooltipBorder = theme === 'dark' ? '#334155' : '#E2E8F0';
  const tooltipText = theme === 'dark' ? '#F8FAFC' : '#0F172A';

  const rfMetrics = mlMetrics?.failureModel.metrics;
  const isoMetrics = mlMetrics?.anomalyModel.metrics;
  const cm = rfMetrics?.confusionMatrix;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            AI Predictions & Machine Learning Diagnostics
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Random Forest failure classification and Isolation Forest anomaly detection trained on the UCI AI4I 2020 dataset.
          </p>
        </div>

        <button
          type="button"
          onClick={onRunBaselineSnapshot}
          disabled={isEvaluating}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isEvaluating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {isEvaluating ? 'Running ML Inference...' : 'Run ML Fleet Prediction'}
        </button>
      </div>

      {/* Model Transparency Notice */}
      <BackendNotice
        title={
          backendConnected && mlMetrics
            ? `Trained ML Pipeline Active — Random Forest & Isolation Forest (${mlMetrics.modelVersion})`
            : 'Offline Fallback Mode — FastAPI ML Service Unreachable'
        }
        description={
          backendConnected && mlMetrics
            ? `Predictions are generated live by persisted scikit-learn RandomForestClassifier (balanced class weights, stratified 80/20 split, ${mlMetrics.dataset.trainSamples.toLocaleString()} train / ${mlMetrics.dataset.testSamples.toLocaleString()} test samples) and IsolationForest trained on the UCI AI4I 2020 Predictive Maintenance Dataset.`
            : 'The Python FastAPI ML server is currently offline. Connect FastAPI to run trained Random Forest failure predictions and Isolation Forest anomaly detection.'
        }
      />

      {/* Trained Model Evaluation KPI Strip */}
      {mlMetrics && rfMetrics && cm && isoMetrics ? (
        <>
          <section
            aria-label="Trained Random Forest evaluation metrics"
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
          >
            <MetricCard
              label="Test Accuracy"
              value={`${(rfMetrics.accuracy * 100).toFixed(2)}%`}
              sublabel={`Held-out AI4I test set (n=${mlMetrics.dataset.testSamples.toLocaleString()})`}
              tone="healthy"
              icon={<CheckCircle2 className="w-4 h-4" />}
            />
            <MetricCard
              label="Failure Precision"
              value={`${(rfMetrics.precision * 100).toFixed(2)}%`}
              sublabel={`TP=${cm.truePositives} · FP=${cm.falsePositives} (ROC-AUC ${(rfMetrics.rocAuc * 100).toFixed(1)}%)`}
              tone="neutral"
              icon={<BrainCircuit className="w-4 h-4" />}
            />
            <MetricCard
              label="Failure Recall"
              value={`${(rfMetrics.recall * 100).toFixed(2)}%`}
              sublabel={`Captured ${cm.truePositives} of ${mlMetrics.dataset.classDistribution.testFailures} test failures`}
              tone="neutral"
              icon={<Activity className="w-4 h-4" />}
            />
            <MetricCard
              label="Failure F1-Score"
              value={`${(rfMetrics.f1Score * 100).toFixed(2)}%`}
              sublabel={`Class imbalance: ${mlMetrics.dataset.classDistribution.failureRatePercent}% failures (balanced weights)`}
              tone="neutral"
              icon={<Cpu className="w-4 h-4" />}
            />
          </section>

          {/* Confusion Matrix + Feature Importance */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  Confusion Matrix (Held-Out Test Set)
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Zero-leakage evaluation on {mlMetrics.dataset.testSamples.toLocaleString()} stratified AI4I 2020 records
                </p>

                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-center border-collapse text-xs">
                    <thead>
                      <tr className="text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-2 text-left font-medium">Actual \ Predicted</th>
                        <th className="py-2 px-3 font-medium">Pred: No (0)</th>
                        <th className="py-2 px-3 font-medium">Pred: Yes (1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      <tr>
                        <td className="py-3 px-2 text-left font-medium text-slate-700 dark:text-slate-300">
                          Actual: No (0)
                        </td>
                        <td className="py-3 px-3 bg-emerald-50/70 dark:bg-emerald-950/30 font-mono font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums">
                          {cm.trueNegatives}
                          <div className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                            True Neg
                          </div>
                        </td>
                        <td className="py-3 px-3 bg-amber-50/60 dark:bg-amber-950/25 font-mono font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                          {cm.falsePositives}
                          <div className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                            False Pos
                          </div>
                        </td>
                      </tr>
                      <tr>
                        <td className="py-3 px-2 text-left font-medium text-slate-700 dark:text-slate-300">
                          Actual: Yes (1)
                        </td>
                        <td className="py-3 px-3 bg-red-50/60 dark:bg-red-950/25 font-mono font-semibold text-red-800 dark:text-red-300 tabular-nums">
                          {cm.falseNegatives}
                          <div className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                            False Neg
                          </div>
                        </td>
                        <td className="py-3 px-3 bg-blue-50/70 dark:bg-blue-950/30 font-mono font-semibold text-blue-800 dark:text-blue-300 tabular-nums">
                          {cm.truePositives}
                          <div className="text-[10px] font-sans font-normal text-slate-500 dark:text-slate-400">
                            True Pos
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-slate-800 dark:text-slate-200">Isolation Forest:</strong>{' '}
                  {isoMetrics.testAnomaliesFlagged} anomalies flagged ({isoMetrics.testAnomalyRatePercent}% of test set)
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  seed={mlMetrics.randomState}
                </span>
              </div>
            </div>

            <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                    Random Forest Feature Importances
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Relative decision weight across the 5 selected AI4I 2020 sensor channels
                  </p>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Trained: {mlMetrics.trainedAt}
                </span>
              </div>

              <div className="mt-4 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={featureImportanceChartData}
                    layout="vertical"
                    margin={{ top: 4, right: 24, left: 20, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      unit="%"
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: gridColor }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={132}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      formatter={(val) => [`${Number(val ?? 0).toFixed(2)}%`, 'Feature Importance']}
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: tooltipBorder,
                        borderRadius: '6px',
                        color: tooltipText,
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="importance" fill="#2563EB" radius={[0, 4, 4, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </section>
        </>
      ) : null}

      {/* Interactive Live AI4I Sensor Inference Panel */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Live AI4I Sensor Failure & Anomaly Inference
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Submit the 5 physical AI4I sensor readings directly to the trained Random Forest and Isolation Forest models
            </p>
          </div>
          <div
            role="group"
            aria-label="Load AI4I sensor presets"
            className="inline-flex flex-wrap items-center gap-1.5"
          >
            {SENSOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset.id)}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleLivePredictSubmit} className="lg:col-span-5 space-y-4">
            <div>
              <label
                htmlFor="ml-machine-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Sample Label
              </label>
              <input
                id="ml-machine-name"
                type="text"
                value={machineName}
                onChange={(e) => setMachineName(e.target.value)}
                required
                className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="ml-air-temp"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Air Temperature [K]
                </label>
                <input
                  id="ml-air-temp"
                  type="number"
                  step="0.1"
                  min="250"
                  max="360"
                  value={airTemp}
                  onChange={(e) => setAirTemp(e.target.value)}
                  required
                  className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="ml-proc-temp"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Process Temperature [K]
                </label>
                <input
                  id="ml-proc-temp"
                  type="number"
                  step="0.1"
                  min="260"
                  max="380"
                  value={processTemp}
                  onChange={(e) => setProcessTemp(e.target.value)}
                  required
                  className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="ml-rpm"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Rotational Speed [rpm]
                </label>
                <input
                  id="ml-rpm"
                  type="number"
                  step="1"
                  min="100"
                  max="10000"
                  value={rpm}
                  onChange={(e) => setRpm(e.target.value)}
                  required
                  className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label
                  htmlFor="ml-torque"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Torque [Nm]
                </label>
                <input
                  id="ml-torque"
                  type="number"
                  step="0.1"
                  min="0"
                  max="150"
                  value={torque}
                  onChange={(e) => setTorque(e.target.value)}
                  required
                  className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="ml-tool-wear"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Tool Wear [min]
                </label>
                <input
                  id="ml-tool-wear"
                  type="number"
                  step="1"
                  min="0"
                  max="400"
                  value={toolWear}
                  onChange={(e) => setToolWear(e.target.value)}
                  required
                  className="mt-1 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <input
                type="checkbox"
                checked={persistLive}
                onChange={(e) => setPersistLive(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-600"
              />
              Log result to MongoDB prediction history
            </label>

            {liveError ? (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {liveError}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={isPredictingLive || !backendConnected}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
            >
              <BrainCircuit className="w-4 h-4" aria-hidden="true" />
              {isPredictingLive ? 'Evaluating Trained Models...' : 'Predict Failure'}
            </button>
          </form>

          {/* Live Inference Output Card */}
          <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-5">
            {!liveResult ? (
              <div className="py-10 text-center space-y-2">
                <Cpu className="w-7 h-7 mx-auto text-slate-400 dark:text-slate-500" aria-hidden="true" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Ready for Real-Time ML Inference
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Select a preset or adjust the five AI4I sensor channels and click Predict Failure to score with the persisted Random Forest and Isolation Forest models.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Machine Failure</p>
                    <p
                      className={`mt-1 font-mono text-lg font-bold ${
                        liveResult.machineFailure === 'Yes'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {liveResult.machineFailure}
                    </p>
                  </div>

                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Failure Prob.</p>
                    <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-50">
                      {liveResult.failureProbability.toFixed(1)}%
                    </p>
                  </div>

                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Risk Tier</p>
                    <div className="mt-1.5">
                      <RiskTierInline label={liveResult.riskLevel} />
                    </div>
                  </div>

                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Isolation Forest</p>
                    <p
                      className={`mt-1 text-xs font-semibold ${
                        liveResult.anomalyDetection.isAnomaly
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {liveResult.anomalyDetection.status}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                      score {liveResult.anomalyDetection.anomalyScore.toFixed(3)}
                    </p>
                  </div>
                </div>

                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Predicted Failure Category:
                  </span>{' '}
                  {liveResult.predictedFailureCategory}
                </div>

                {/* Probable vs Confirmed Root Cause Distinction */}
                <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Probable Contributing Factors (Not Confirmed Causes)
                    </h3>
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                      0 Confirmed Remotely
                    </span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc list-inside">
                    {liveResult.rootCauseAnalysis.probableCauses.map((cause, idx) => (
                      <li key={idx} className="leading-relaxed">
                        {cause}
                      </li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-200 dark:border-slate-800 pt-2">
                    {liveResult.rootCauseAnalysis.confirmationNote}
                  </p>
                </div>

                {/* Recommended Maintenance Action */}
                {liveResult.maintenanceRecommendations[0] ? (
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Recommended Action: {liveResult.maintenanceRecommendations[0].title}
                      </h3>
                      <PriorityText priority={liveResult.maintenanceRecommendations[0].priority} />
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {liveResult.maintenanceRecommendations[0].actionSummary}
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Risk Distribution + Top Flagged Machines */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
            Fleet ML Risk Distribution
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Machines classified as Low, Medium, or High failure risk by Random Forest
          </p>
          <div className="mt-4 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={riskDistribution} margin={{ top: 8, right: 12, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="level"
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: tickColor, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: tooltipBg,
                    borderColor: tooltipBorder,
                    borderRadius: '6px',
                    color: tooltipText,
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" name="Machines" radius={[4, 4, 0, 0]} barSize={42}>
                  {riskDistribution.map((entry) => (
                    <Cell key={entry.level} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <div className="flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  Highest Failure Probability Assets
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Ranked by live Random Forest failure probability and Isolation Forest anomaly detection
                </p>
              </div>
              <div
                role="group"
                aria-label="Filter predictions by risk classification"
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800 w-fit"
              >
                {(['all', 'High', 'Medium', 'Low'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setRiskFilter(level)}
                    className={`px-3 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      riskFilter === level
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-50 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {level === 'all' ? 'All' : level}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
              {filteredPredictions.slice(0, 4).map((item) => {
                const prob = item.failureProbability ?? item.baselineRiskPercent;
                const riskLabel = resolveRiskLabel(item);
                return (
                  <div
                    key={item.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => onInspectMachine(item.machineId)}
                          className="font-mono font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          {item.machineId}
                        </button>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.machineName}
                        </span>
                        {item.anomalyDetected ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                            Anomaly
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {item.predictedCondition}
                      </p>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {prob.toFixed(1)}%
                        </p>
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">
                          Failure: {item.machineFailure ?? (prob >= 50 ? 'Yes' : 'No')}
                        </p>
                      </div>
                      <RiskTierInline label={riskLabel} />
                    </div>
                  </div>
                );
              })}
              {filteredPredictions.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No machines currently classified under {riskFilter} risk.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Complete Fleet ML Prediction Table */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
              Fleet Failure Predictions & Anomaly Detection
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Showing {filteredPredictions.length} of {predictions.length} assets · Engine:{' '}
              {backendConnected ? 'Trained Random Forest + Isolation Forest' : 'Local Fallback'}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Machine</th>
                <th className="py-3 px-3 whitespace-nowrap">Failure</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Failure Prob.</th>
                <th className="py-3 px-3 whitespace-nowrap">Risk Level</th>
                <th className="py-3 px-3 whitespace-nowrap">Anomaly Status</th>
                <th className="py-3 px-3 whitespace-nowrap">Predicted Category</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Horizon</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
              {filteredPredictions.map((pred) => {
                const prob = pred.failureProbability ?? pred.baselineRiskPercent;
                const riskLabel = resolveRiskLabel(pred);
                const failureFlag = pred.machineFailure ?? (prob >= 50 ? 'Yes' : 'No');
                return (
                  <tr key={pred.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 pl-6 pr-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectMachine(pred.machineId)}
                        className="text-left group"
                      >
                        <div className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400 group-hover:underline">
                          {pred.machineId}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {pred.machineName}
                        </div>
                      </button>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <span
                        className={`font-mono text-xs font-semibold ${
                          failureFlag === 'Yes'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {failureFlag}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full ${
                              riskLabel === 'High'
                                ? 'bg-red-600'
                                : riskLabel === 'Medium'
                                ? 'bg-amber-600'
                                : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(2, prob))}%` }}
                          />
                        </div>
                        <span className="font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100 w-11 text-right">
                          {prob.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap">
                      <RiskTierInline label={riskLabel} />
                    </td>
                    <td className="py-3.5 px-3 whitespace-nowrap text-xs">
                      {pred.anomalyDetected ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
                          <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                          Anomalous
                          {typeof pred.anomalyScore === 'number'
                            ? ` (${pred.anomalyScore.toFixed(3)})`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400">
                          Normal
                          {typeof pred.anomalyScore === 'number'
                            ? ` (${pred.anomalyScore.toFixed(3)})`
                            : ''}
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-700 dark:text-slate-200">
                      {pred.predictedCondition}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {pred.estimatedHorizonHours ? `~${pred.estimatedHorizonHours} h` : 'Nominal'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Prediction History Log */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-50">
            Prediction History Log
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Persisted Random Forest and Isolation Forest evaluation snapshots stored in MongoDB
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-6 pr-3 whitespace-nowrap">Evaluated At</th>
                <th className="py-3 px-3 whitespace-nowrap">Machine ID</th>
                <th className="py-3 px-3 whitespace-nowrap">Model</th>
                <th className="py-3 px-3 whitespace-nowrap">Failure</th>
                <th className="py-3 px-3 whitespace-nowrap">Category Assessed</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Probability</th>
                <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">Risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {predictionHistory.map((entry) => {
                const prob = entry.failureProbability ?? entry.baselineRiskPercent;
                const riskLabel = resolveRiskLabel(entry);
                return (
                  <tr key={entry.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 pl-6 pr-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {entry.evaluatedAt}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {entry.machineId}
                    </td>
                    <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {entry.assessmentMode === 'ml_random_forest'
                        ? 'Random Forest + IsoForest'
                        : 'Threshold Baseline'}
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold whitespace-nowrap text-slate-800 dark:text-slate-200">
                      {entry.machineFailure ?? (prob >= 50 ? 'Yes' : 'No')}
                    </td>
                    <td className="py-3 px-3 text-slate-700 dark:text-slate-300">
                      {entry.predictedCondition}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {prob.toFixed(1)}%
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                      <RiskTierInline label={riskLabel} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
