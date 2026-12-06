import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  MessageSquareText,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  fetchAssistantStatusApi,
  sendAssistantMessageApi,
  type AssistantChatTurn,
  type AssistantReportContext,
} from '../services/api';
import type {
  FleetAlert,
  MLModelMetrics,
  MachineTelemetry,
  MaintenanceRecommendation,
  PredictionRecord,
  RootCauseEntry,
} from '../types/maintenance';
import { computeFleetSummary } from '../utils/diagnosticsEngine';

interface AssistantPageProps {
  machines: MachineTelemetry[];
  predictions: PredictionRecord[];
  alerts: FleetAlert[];
  rootCauses: RootCauseEntry[];
  recommendations: MaintenanceRecommendation[];
  mlMetrics: MLModelMetrics | null;
  selectedMachineId: string | null;
  onSelectMachine: (machineId: string | null) => void;
  backendConnected: boolean;
  pendingPrompt: string | null;
  pendingReportSummary: AssistantReportContext | null;
  onConsumePendingPrompt: () => void;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  groundedMachineId?: string | null;
  groundingSource?: string;
}

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((segment, index) => {
    if (segment.startsWith('**') && segment.endsWith('**') && segment.length > 4) {
      return (
        <strong key={index} className="font-semibold text-slate-900 dark:text-slate-50">
          {segment.slice(2, -2)}
        </strong>
      );
    }
    return <span key={index}>{segment}</span>;
  });
}

function renderFormattedReply(text: string): ReactNode {
  const lines = text.split(/\r?\n/);
  const blocks: ReactNode[] = [];
  let bulletBuffer: string[] = [];

  const flushBullets = (keyPrefix: string) => {
    if (bulletBuffer.length === 0) return;
    blocks.push(
      <ul
        key={`ul-${keyPrefix}`}
        className="list-disc pl-5 space-y-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-200"
      >
        {bulletBuffer.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    bulletBuffer = [];
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushBullets(String(index));
      return;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      bulletBuffer.push(trimmed.replace(/^[-*•]\s+/, ''));
      return;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      bulletBuffer.push(trimmed.replace(/^\d+\.\s+/, ''));
      return;
    }

    flushBullets(String(index));

    if (/^#{1,3}\s+/.test(trimmed)) {
      const heading = trimmed.replace(/^#{1,3}\s+/, '');
      blocks.push(
        <h4
          key={`h-${index}`}
          className="text-sm font-semibold text-slate-900 dark:text-slate-50 pt-1"
        >
          {renderInlineBold(heading)}
        </h4>
      );
      return;
    }

    blocks.push(
      <p
        key={`p-${index}`}
        className="text-sm leading-relaxed text-slate-700 dark:text-slate-200"
      >
        {renderInlineBold(trimmed)}
      </p>
    );
  });

  flushBullets('end');

  return <div className="space-y-2.5">{blocks}</div>;
}

export function AssistantPage({
  machines,
  predictions,
  alerts,
  rootCauses,
  recommendations,
  mlMetrics,
  selectedMachineId,
  onSelectMachine,
  backendConnected,
  pendingPrompt,
  pendingReportSummary,
  onConsumePendingPrompt,
}: AssistantPageProps) {
  const [focusId, setFocusId] = useState<string>(selectedMachineId ?? 'ALL');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [assistantConfigured, setAssistantConfigured] = useState<boolean | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const consumedPromptRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAssistantStatusApi()
      .then((res) => {
        if (active) setAssistantConfigured(res.configured);
      })
      .catch(() => {
        if (active) setAssistantConfigured(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (selectedMachineId && machines.some((m) => m.id === selectedMachineId)) {
      setFocusId(selectedMachineId);
    }
  }, [selectedMachineId, machines]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isSending]);

  const fleetSummary = useMemo(() => computeFleetSummary(machines), [machines]);

  const focusMachine = useMemo(
    () => (focusId === 'ALL' ? null : machines.find((m) => m.id === focusId) ?? null),
    [focusId, machines]
  );

  const focusPrediction = useMemo(
    () => (focusMachine ? predictions.find((p) => p.machineId === focusMachine.id) ?? null : null),
    [focusMachine, predictions]
  );

  const focusRca = useMemo(
    () => (focusMachine ? rootCauses.find((r) => r.machineId === focusMachine.id) ?? null : null),
    [focusMachine, rootCauses]
  );

  const focusAlerts = useMemo(
    () => (focusMachine ? alerts.filter((a) => a.machineId === focusMachine.id) : alerts),
    [focusMachine, alerts]
  );

  const focusRecommendations = useMemo(
    () =>
      focusMachine
        ? recommendations.filter((r) => r.machineId === focusMachine.id)
        : recommendations,
    [focusMachine, recommendations]
  );

  const quickPrompts = useMemo(() => {
    const targetLabel = focusMachine ? focusMachine.id : 'our highest-risk machines';
    return [
      {
        label: 'Explain failure prediction',
        prompt: focusMachine
          ? `Explain the Random Forest failure prediction and probability for ${focusMachine.id} in simple, plain language.`
          : 'Explain our highest-risk machine failure predictions across the fleet in simple language.',
      },
      {
        label: 'Explain abnormal sensors',
        prompt: focusMachine
          ? `Explain the abnormal sensor readings and Isolation Forest anomaly score for ${focusMachine.id}.`
          : 'Which machines currently have abnormal sensor readings or Isolation Forest anomalies, and what do those numbers mean?',
      },
      {
        label: 'Probable vs confirmed root causes',
        prompt: focusMachine
          ? `What are the probable contributing root causes for ${focusMachine.id}, and what must technicians verify before confirming a failure?`
          : 'Summarize the probable root causes across our critical and attention machines, and explain what still needs physical inspection to confirm.',
      },
      {
        label: 'Recommend maintenance actions',
        prompt: `What prioritized maintenance and preventive actions should our team schedule first for ${targetLabel}?`,
      },
      {
        label: 'Summarize machine health',
        prompt: focusMachine
          ? `Give me a concise health briefing on ${focusMachine.id}, including its current sensors, alerts, and operating risk.`
          : 'Give me an overall fleet health briefing including healthy, attention, and critical machines.',
      },
      {
        label: 'Explain prediction report',
        prompt:
          'Explain our current fleet prediction and maintenance report for a plant operations manager, highlighting top risks and next maintenance steps.',
      },
    ];
  }, [focusMachine]);

  const sendMessage = useCallback(
    async (
      rawText: string,
      overrideMachineId?: string | null,
      reportSummary?: AssistantReportContext | null
    ) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSending) return;

      const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const userMessage: ChatMessageItem = {
        id: `USR-${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp,
      };

      const historyTurns: AssistantChatTurn[] = messages.slice(-8).map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMessage]);
      setInputValue('');
      setErrorMessage(null);
      setIsSending(true);

      const effectiveMachineId =
        overrideMachineId !== undefined ? overrideMachineId : focusId === 'ALL' ? null : focusId;

      try {
        const res = await sendAssistantMessageApi({
          message: trimmed,
          machineId: effectiveMachineId,
          history: historyTurns,
          reportSummary: reportSummary ?? null,
        });

        const replyTime = new Date(res.generatedAt).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `AST-${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            timestamp: replyTime,
            groundedMachineId: res.groundedMachineId,
            groundingSource: res.groundingSource,
          },
        ]);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to reach the AI Maintenance Assistant right now.';
        setErrorMessage(msg);
      } finally {
        setIsSending(false);
      }
    },
    [focusId, isSending, messages]
  );

  // Trigger handoff prompt when user clicks "Explain Report with AI Copilot" from ReportsPage
  useEffect(() => {
    if (!pendingPrompt || consumedPromptRef.current === pendingPrompt) return;
    consumedPromptRef.current = pendingPrompt;
    setFocusId('ALL');
    void sendMessage(pendingPrompt, null, pendingReportSummary);
    onConsumePendingPrompt();
  }, [pendingPrompt, pendingReportSummary, onConsumePendingPrompt, sendMessage]);

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(inputValue);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore clipboard denials in sandboxed iframes
    }
  };

  const handleSelectFocus = (value: string) => {
    setFocusId(value);
    onSelectMachine(value === 'ALL' ? null : value);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            AI Maintenance Assistant
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Ask Gemini to explain live Random Forest failure predictions, abnormal sensor readings, probable root causes, maintenance actions, or fleet reports.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
          <label
            htmlFor="assistant-machine-focus"
            className="text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap"
          >
            Focus Asset
          </label>
          <select
            id="assistant-machine-focus"
            value={focusId}
            onChange={(e) => handleSelectFocus(e.target.value)}
            className="w-full sm:w-auto max-w-full min-w-0 px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="ALL">Entire Fleet ({machines.length} machines)</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id} — {m.name} ({m.status.toUpperCase()})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Grounded Telemetry & ML Context Panel */}
        <aside className="lg:col-span-4 space-y-4">
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50">
                  Live Grounded Context
                </h2>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                {backendConnected ? 'Live ML' : 'Local'}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              Every response is grounded directly in live plant sensor data and trained AI4I 2020 ML predictions. Predicted failures are never reported as confirmed without inspection.
            </p>

            {focusMachine ? (
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                      {focusMachine.id}
                    </p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {focusMachine.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {focusMachine.type} · {focusMachine.location}
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-semibold uppercase ${
                      focusMachine.status === 'critical'
                        ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                        : focusMachine.status === 'attention'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {focusMachine.status}
                  </span>
                </div>

                {/* Live Sensor Grid */}
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Temperature</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {focusMachine.temperature.toFixed(1)} °C
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Vibration</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {focusMachine.vibration.toFixed(2)} mm/s
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Pressure</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {focusMachine.pressure.toFixed(2)} bar
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Speed</p>
                    <p className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {focusMachine.rotationalSpeed} RPM
                    </p>
                  </div>
                </div>

                {/* Live ML Prediction Snapshot */}
                {focusPrediction ? (
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">ML Failure Predicted</span>
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {focusPrediction.machineFailure ?? 'No'} (
                        {(focusPrediction.failureProbability ?? focusPrediction.baselineRiskPercent).toFixed(1)}
                        %)
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Risk Tier</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {focusPrediction.mlRiskLabel ?? focusPrediction.riskLevel}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Isolation Forest</span>
                      <span
                        className={`font-medium ${
                          focusPrediction.anomalyDetected
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {focusPrediction.anomalyDetected ? 'Anomalous' : 'Normal'}
                      </span>
                    </div>
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      Condition: <span className="font-medium text-slate-800 dark:text-slate-200">{focusPrediction.predictedCondition}</span>
                    </div>
                  </div>
                ) : null}

                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Active alerts: {focusAlerts.length}</span>
                  <span>Open tasks: {focusRecommendations.length}</span>
                </div>

                {focusRca ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Probable suspect (unconfirmed):{' '}
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {focusRca.primarySuspect}
                    </span>
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Total Machines</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {fleetSummary.total}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Critical / Attention</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-red-700 dark:text-red-400">
                      {fleetSummary.critical} / {fleetSummary.attention}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Active Alerts</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {alerts.length}
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-2.5">
                    <p className="text-slate-500 dark:text-slate-400">Maintenance Tasks</p>
                    <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {recommendations.length}
                    </p>
                  </div>
                </div>

                {mlMetrics ? (
                  <div className="rounded-md border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1 text-slate-600 dark:text-slate-400">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      Trained Model Context ({mlMetrics.modelVersion})
                    </p>
                    <p className="font-mono tabular-nums">
                      RF Accuracy: {(mlMetrics.failureModel.metrics.accuracy * 100).toFixed(2)}% · F1:{' '}
                      {(mlMetrics.failureModel.metrics.f1Score * 100).toFixed(2)}%
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </section>

          {/* Suggested Diagnostic Prompts */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Diagnostic Prompt Starters
            </h2>
            <div className="space-y-2">
              {quickPrompts.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={isSending}
                  onClick={() => void sendMessage(item.prompt)}
                  className="w-full text-left px-3 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 hover:border-blue-500/60 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 disabled:opacity-50 transition-colors"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </section>
        </aside>

        {/* Right: Conversational Assistant Thread */}
        <section
          aria-label="AI Maintenance Assistant conversation"
          className="lg:col-span-8 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col min-h-[520px] lg:h-[calc(100vh-13rem)] max-h-[680px]"
        >
          {/* Thread Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-md bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-50 truncate">
                  Predictive Maintenance Copilot Chat
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  Grounded in {focusMachine ? `${focusMachine.id} telemetry & fleet ML data` : `all ${machines.length} machines & trained ML models`}
                </p>
              </div>
            </div>

            {messages.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorMessage(null);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Clear Chat
              </button>
            ) : null}
          </div>

          {assistantConfigured === false ? (
            <div
              role="alert"
              className="mx-5 mt-4 flex items-start gap-2.5 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Gemini API is not configured on the server yet. Configure{' '}
                <code className="font-mono font-semibold">GEMINI_API_KEY</code> in Settings &gt; Secrets (or server environment) to enable live responses.
              </p>
            </div>
          ) : null}

          {/* Scrollable Message List */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-10 space-y-3">
                <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                  <MessageSquareText className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Ask about any machine, anomaly, or prediction report
                </h3>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Select a specific machine above or keep the entire fleet in focus, then ask a question below or pick a diagnostic starter on the left.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-lg px-4 py-3 ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white text-sm leading-relaxed'
                        : 'bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      <p className="whitespace-pre-wrap">{msg.text}</p>
                    ) : (
                      renderFormattedReply(msg.text)
                    )}
                  </div>

                  <div className="mt-1.5 flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 px-1">
                    <span>
                      {msg.role === 'user' ? 'You' : 'Predictive Maintenance Copilot'} · {msg.timestamp}
                    </span>
                    {msg.role === 'assistant' && msg.groundedMachineId ? (
                      <span className="font-mono">Focus: {msg.groundedMachineId}</span>
                    ) : null}
                    {msg.role === 'assistant' ? (
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.text)}
                        className="inline-flex items-center gap-1 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))
            )}

            {isSending ? (
              <div className="flex items-start">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                  Analyzing live sensor telemetry &amp; trained ML predictions...
                </div>
              </div>
            ) : null}

            {errorMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-800 dark:text-red-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            <div ref={transcriptEndRef} />
          </div>

          {/* Input Composer */}
          <form
            onSubmit={handleFormSubmit}
            className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40"
          >
            <div className="flex items-end gap-2.5">
              <label htmlFor="assistant-chat-input" className="sr-only">
                Ask the AI Maintenance Assistant
              </label>
              <textarea
                id="assistant-chat-input"
                rows={2}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage(inputValue);
                  }
                }}
                placeholder={
                  focusMachine
                    ? `Ask about ${focusMachine.id} sensors, failure probability, root causes, or maintenance...`
                    : 'Ask about fleet health, abnormal sensors, failure predictions, or maintenance priorities...'
                }
                disabled={isSending}
                className="flex-1 resize-none rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSending || inputValue.trim().length === 0}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 h-[42px] rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors shrink-0"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
