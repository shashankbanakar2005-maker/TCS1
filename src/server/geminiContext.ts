export interface AssistantChatMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AssistantReportSummary {
  title?: string;
  scope?: string;
  facilityName?: string;
  preparedBy?: string;
  includeHealthyMachines?: boolean;
  includeSensorTables?: boolean;
  includeRootCause?: boolean;
  includeMaintenancePlan?: boolean;
}

export interface AssistantChatRequest {
  message: string;
  machineId: string | null;
  history: AssistantChatMessage[];
  reportSummary: AssistantReportSummary | null;
}

export interface LiveMachineSnapshot {
  id: string;
  name: string;
  type: string;
  location: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rotationalSpeed: number;
  airTemperatureK?: number;
  processTemperatureK?: number;
  torqueNm?: number;
  toolWearMin?: number;
  operatingHours: number;
  lastMaintenanceDate: string;
  status: string;
  healthIndex: number;
}

export interface LivePredictionSnapshot {
  machineId: string;
  machineName: string;
  evaluatedAt: string;
  assessmentMode: string;
  machineFailure?: 'Yes' | 'No';
  predictedCondition: string;
  baselineRiskPercent: number;
  failureProbability?: number;
  riskLevel: string;
  mlRiskLabel?: string;
  anomalyDetected?: boolean;
  anomalyScore?: number | null;
  estimatedHorizonHours?: number | null;
  triggeringMetrics?: string[];
  probableCauses?: string[];
  confirmedCauses?: string[];
  confirmationNote?: string | null;
  verificationSteps?: string[];
  abnormalFeatures?: Array<{
    feature: string;
    value: number;
    unit: string;
    trainingRange: string;
    zScore: number;
    direction: string;
    severity: string;
  }>;
}

export interface LiveAlertSnapshot {
  id: string;
  machineId: string;
  machineName: string;
  severity: string;
  parameter: string;
  reading: string;
  threshold: string;
  message: string;
  acknowledged: boolean;
}

export interface LiveRootCauseSnapshot {
  machineId: string;
  machineName: string;
  status: string;
  primarySuspect: string;
  probableCauses?: string[];
  confirmedCauses?: string[];
  confirmationNote?: string;
  anomalyDetected?: boolean;
  anomalyScore?: number | null;
  predictedFailureCategory?: string | null;
  failureProbability?: number | null;
  engineeringExplanation: string;
  verificationSteps?: string[];
}

export interface LiveRecommendationSnapshot {
  machineId: string;
  machineName: string;
  title: string;
  actionSummary: string;
  priority: string;
  status: string;
  estimatedDowntimeHours: number;
  suggestedWindow: string;
  preventiveTip: string;
  relatedParameter: string;
  failureCategory?: string | null;
}

export interface LiveMlMetricsSnapshot {
  modelVersion?: string;
  trainedAt?: string;
  dataset?: {
    datasetName?: string;
    cleanedRows?: number;
    trainSamples?: number;
    testSamples?: number;
  };
  failureModel?: {
    algorithm?: string;
    metrics?: {
      accuracy?: number;
      precision?: number;
      recall?: number;
      f1Score?: number;
      rocAuc?: number;
    };
    featureImportances?: Array<{
      feature: string;
      importancePercent: number;
    }>;
  };
  anomalyModel?: {
    algorithm?: string;
    metrics?: {
      testAnomalyRatePercent?: number;
      failureAnomalyOverlapPercent?: number;
    };
  };
}

export interface LiveFleetContextPayload {
  summary: {
    total: number;
    healthy: number;
    attention: number;
    critical: number;
    averageHealthIndex: number;
  };
  machines: LiveMachineSnapshot[];
  predictions: LivePredictionSnapshot[];
  alerts: LiveAlertSnapshot[];
  rootCauses: LiveRootCauseSnapshot[];
  recommendations: LiveRecommendationSnapshot[];
  storageBackend?: string;
  mlMetrics?: LiveMlMetricsSnapshot | null;
}

export interface ValidationResult {
  ok: true;
  data: AssistantChatRequest;
}

export interface ValidationError {
  ok: false;
  error: string;
}

export function validateChatPayload(body: unknown): ValidationResult | ValidationError {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  if (typeof record.message !== 'string') {
    return { ok: false, error: 'A text message is required.' };
  }

  const trimmedMessage = record.message.trim();
  if (trimmedMessage.length === 0) {
    return { ok: false, error: 'Message cannot be empty.' };
  }
  if (trimmedMessage.length > 2000) {
    return { ok: false, error: 'Message exceeds the 2,000-character limit.' };
  }

  let machineId: string | null = null;
  if (typeof record.machineId === 'string' && record.machineId.trim().length > 0) {
    const cleanId = record.machineId.trim();
    if (cleanId.length > 64) {
      return { ok: false, error: 'machineId is too long.' };
    }
    machineId = cleanId;
  }

  const history: AssistantChatMessage[] = [];
  if (Array.isArray(record.history)) {
    const recent = record.history.slice(-10);
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const role = entry.role === 'assistant' ? 'assistant' : entry.role === 'user' ? 'user' : null;
      const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 2000) : '';
      if (role && text.length > 0) {
        history.push({ role, text });
      }
    }
  }

  let reportSummary: AssistantReportSummary | null = null;
  if (record.reportSummary && typeof record.reportSummary === 'object') {
    const rawReport = record.reportSummary as Record<string, unknown>;
    reportSummary = {
      title: typeof rawReport.title === 'string' ? rawReport.title.trim().slice(0, 160) : undefined,
      scope: typeof rawReport.scope === 'string' ? rawReport.scope.trim().slice(0, 64) : undefined,
      facilityName:
        typeof rawReport.facilityName === 'string'
          ? rawReport.facilityName.trim().slice(0, 120)
          : undefined,
      preparedBy:
        typeof rawReport.preparedBy === 'string'
          ? rawReport.preparedBy.trim().slice(0, 120)
          : undefined,
      includeHealthyMachines: Boolean(rawReport.includeHealthyMachines),
      includeSensorTables: Boolean(rawReport.includeSensorTables),
      includeRootCause: Boolean(rawReport.includeRootCause),
      includeMaintenancePlan: Boolean(rawReport.includeMaintenancePlan),
    };
  }

  return {
    ok: true,
    data: {
      message: trimmedMessage,
      machineId,
      history,
      reportSummary,
    },
  };
}

export function buildAssistantSystemInstruction(): string {
  return [
    'You are the Predictive Maintenance Copilot — an industrial reliability engineering assistant helping plant operators and maintenance technicians interpret real sensor telemetry, trained machine learning predictions, anomaly scores, root cause analyses, maintenance plans, and fleet reports.',
    '',
    'CORE CAPABILITIES:',
    '1. Explain machine failure predictions (Random Forest classifier Yes/No, failure probability %, Low/Medium/High risk) in clear, plain language.',
    '2. Explain abnormal sensor readings (temperature, vibration, pressure, rotational speed, torque, tool wear) and Isolation Forest anomaly flags.',
    '3. Describe probable contributing root causes based on the sensor deviations and ML feature contributions.',
    '4. Suggest appropriate, prioritized maintenance actions and preventive steps aligned with detected conditions.',
    '5. Answer fleet and machine-specific health questions accurately.',
    '6. Explain fleet prediction and PDF maintenance reports clearly for engineers or plant managers.',
    '',
    'STRICT ACCURACY & SAFETY RULES (NON-NEGOTIABLE):',
    '- ONLY use the real telemetry readings, ML predictions, anomaly flags, root cause notes, alerts, and maintenance tasks provided in the LIVE PLANT TELEMETRY & ML CONTEXT block.',
    '- NEVER invent, estimate, or hallucinate sensor numbers, machine IDs, timestamps, or metrics that are not present in the provided context. If a data point is absent, explicitly state that it is not available in the current snapshot.',
    '- NEVER claim that a machine failure or root cause is confirmed when it is only predicted by the ML model or flagged as an anomaly. Always clearly distinguish probable/predicted causes from confirmed causes (which require physical inspection or teardown verification).',
    '- Present practical, structured guidance using short plain-text section headings and concise bullet points. Keep answers clear and focused (typically 120-320 words unless the user asks for a comprehensive report explanation).',
  ].join('\n');
}

function formatNumber(value: number | null | undefined, decimals = 2): string {
  if (typeof value !== 'number' || Number.isNaN(value)) return 'N/A';
  return value.toFixed(decimals);
}

export function buildGroundedContextDocument(
  ctx: LiveFleetContextPayload,
  focusMachineId?: string | null,
  reportSummary?: AssistantReportSummary | null
): string {
  const lines: string[] = [];
  const predByMachine = new Map(ctx.predictions.map((p) => [p.machineId, p]));
  const rcaByMachine = new Map(ctx.rootCauses.map((r) => [r.machineId, r]));

  lines.push('=== LIVE PLANT TELEMETRY & ML CONTEXT ===');
  lines.push(
    `Fleet Summary: Total=${ctx.summary.total}, Healthy=${ctx.summary.healthy}, Attention=${ctx.summary.attention}, Critical=${ctx.summary.critical}, Average Health Index=${ctx.summary.averageHealthIndex}/100`
  );
  if (ctx.storageBackend) {
    lines.push(`Data Storage Backend: ${ctx.storageBackend}`);
  }

  if (ctx.mlMetrics) {
    const fm = ctx.mlMetrics.failureModel;
    const am = ctx.mlMetrics.anomalyModel;
    lines.push('');
    lines.push('--- Trained ML Model Metadata ---');
    lines.push(
      `Model Version: ${ctx.mlMetrics.modelVersion ?? 'N/A'} | Dataset: ${ctx.mlMetrics.dataset?.datasetName ?? 'UCI AI4I 2020'} (${ctx.mlMetrics.dataset?.cleanedRows ?? 'N/A'} cleaned rows)`
    );
    if (fm?.metrics) {
      lines.push(
        `Random Forest Failure Classifier: Accuracy=${formatNumber((fm.metrics.accuracy ?? 0) * 100)}%, Precision=${formatNumber((fm.metrics.precision ?? 0) * 100)}%, Recall=${formatNumber((fm.metrics.recall ?? 0) * 100)}%, F1=${formatNumber((fm.metrics.f1Score ?? 0) * 100)}%, ROC-AUC=${formatNumber((fm.metrics.rocAuc ?? 0) * 100)}%`
      );
    }
    if (fm?.featureImportances && fm.featureImportances.length > 0) {
      const topFeatures = fm.featureImportances
        .slice(0, 5)
        .map((f) => `${f.feature} (${formatNumber(f.importancePercent, 1)}%)`)
        .join(', ');
      lines.push(`Top ML Feature Importances: ${topFeatures}`);
    }
    if (am?.metrics) {
      lines.push(
        `Isolation Forest Anomaly Detector: Test Anomaly Rate=${formatNumber(am.metrics.testAnomalyRatePercent, 2)}%, Failure-Anomaly Overlap=${formatNumber(am.metrics.failureAnomalyOverlapPercent, 1)}%`
      );
    }
  }

  if (reportSummary) {
    lines.push('');
    lines.push('--- Active Report Configuration Requested for Explanation ---');
    lines.push(
      `Title: "${reportSummary.title || 'Plant Predictive Maintenance Fleet Report'}" | Scope: ${reportSummary.scope || 'complete'} | Facility: ${reportSummary.facilityName || 'Primary Plant'} | Prepared By: ${reportSummary.preparedBy || 'Reliability Engineering'}`
    );
    lines.push(
      `Included Sections: Sensor Table=${reportSummary.includeSensorTables ? 'Yes' : 'No'} (Include Healthy=${reportSummary.includeHealthyMachines ? 'Yes' : 'No'}), Root Cause Analysis=${reportSummary.includeRootCause ? 'Yes' : 'No'}, Maintenance Plan=${reportSummary.includeMaintenancePlan ? 'Yes' : 'No'}`
    );
  }

  // Focus Machine Detail Block
  const focusMachine = focusMachineId
    ? ctx.machines.find((m) => m.id.toLowerCase() === focusMachineId.toLowerCase())
    : undefined;

  if (focusMachine) {
    const pred = predByMachine.get(focusMachine.id);
    const rca = rcaByMachine.get(focusMachine.id);
    const machineAlerts = ctx.alerts.filter((a) => a.machineId === focusMachine.id);
    const machineRecs = ctx.recommendations.filter((r) => r.machineId === focusMachine.id);

    lines.push('');
    lines.push(`--- SELECTED FOCUS MACHINE: ${focusMachine.id} (${focusMachine.name}) ---`);
    lines.push(
      `Type: ${focusMachine.type} | Location: ${focusMachine.location} | Status: ${focusMachine.status.toUpperCase()} | Health Index: ${focusMachine.healthIndex}/100 | Operating Hours: ${focusMachine.operatingHours}h | Last Maintenance: ${focusMachine.lastMaintenanceDate}`
    );
    lines.push(
      `Plant Sensors: Temperature=${focusMachine.temperature} °C, Vibration=${focusMachine.vibration} mm/s, Pressure=${focusMachine.pressure} bar, Rotational Speed=${focusMachine.rotationalSpeed} RPM`
    );
    if (
      focusMachine.airTemperatureK !== undefined ||
      focusMachine.processTemperatureK !== undefined ||
      focusMachine.torqueNm !== undefined ||
      focusMachine.toolWearMin !== undefined
    ) {
      lines.push(
        `AI4I ML Feature Vector: Air Temp=${formatNumber(focusMachine.airTemperatureK, 1)} K, Process Temp=${formatNumber(focusMachine.processTemperatureK, 1)} K, Rotational Speed=${focusMachine.rotationalSpeed} RPM, Torque=${formatNumber(focusMachine.torqueNm, 1)} Nm, Tool Wear=${formatNumber(focusMachine.toolWearMin, 0)} min`
      );
    }

    if (pred) {
      const prob = pred.failureProbability ?? pred.baselineRiskPercent;
      lines.push(
        `ML Prediction: Mode=${pred.assessmentMode}, Machine Failure Predicted=${pred.machineFailure ?? (prob >= 50 ? 'Yes' : 'No')}, Failure Probability=${formatNumber(prob, 1)}%, Risk Level=${pred.mlRiskLabel ?? pred.riskLevel}, Predicted Condition="${pred.predictedCondition}", Anomaly Detected=${pred.anomalyDetected ? 'Yes (Anomalous)' : 'No (Normal)'} (Score=${pred.anomalyScore ?? 'N/A'})`
      );
      if (pred.abnormalFeatures && pred.abnormalFeatures.length > 0) {
        const featList = pred.abnormalFeatures
          .map(
            (f) =>
              `${f.feature}=${f.value} ${f.unit} (z=${f.zScore}, ${f.direction}, range ${f.trainingRange}, severity=${f.severity})`
          )
          .join('; ');
        lines.push(`Abnormal ML Features: ${featList}`);
      }
      if (pred.probableCauses && pred.probableCauses.length > 0) {
        lines.push(`Probable (Unconfirmed) Causes: ${pred.probableCauses.join(' | ')}`);
      }
      lines.push(
        `Confirmed Causes: ${pred.confirmedCauses && pred.confirmedCauses.length > 0 ? pred.confirmedCauses.join(' | ') : 'None confirmed yet (physical inspection required)'}`
      );
      if (pred.confirmationNote) {
        lines.push(`Confirmation Status Note: ${pred.confirmationNote}`);
      }
    }

    if (rca) {
      lines.push(`Root Cause Primary Suspect (Probable): ${rca.primarySuspect}`);
      lines.push(`Engineering Explanation: ${rca.engineeringExplanation}`);
      if (rca.verificationSteps && rca.verificationSteps.length > 0) {
        lines.push(`Field Verification Steps: ${rca.verificationSteps.join(' | ')}`);
      }
    }

    if (machineAlerts.length > 0) {
      lines.push(
        `Active Alerts (${machineAlerts.length}): ${machineAlerts
          .map((a) => `[${a.severity.toUpperCase()}] ${a.parameter} ${a.reading} vs ${a.threshold}: ${a.message}`)
          .join(' | ')}`
      );
    } else {
      lines.push('Active Alerts: None');
    }

    if (machineRecs.length > 0) {
      lines.push(
        `Recommended Maintenance Actions (${machineRecs.length}): ${machineRecs
          .map(
            (r) =>
              `[${r.priority.toUpperCase()} · ${r.suggestedWindow}] ${r.title}: ${r.actionSummary} (Preventive: ${r.preventiveTip})`
          )
          .join(' | ')}`
      );
    } else {
      lines.push('Recommended Maintenance Actions: Routine monitoring only.');
    }
  }

  // Fleet Overview Table (all machines)
  lines.push('');
  lines.push('--- Fleet Machines & Latest ML Predictions ---');
  for (const m of ctx.machines) {
    const pred = predByMachine.get(m.id);
    const prob = pred ? formatNumber(pred.failureProbability ?? pred.baselineRiskPercent, 1) : 'N/A';
    const failFlag = pred?.machineFailure ?? 'N/A';
    const risk = pred?.mlRiskLabel ?? pred?.riskLevel ?? 'N/A';
    const anom = pred ? (pred.anomalyDetected ? 'Anomalous' : 'Normal') : 'N/A';
    const condition = pred?.predictedCondition ?? 'No prediction record';
    lines.push(
      `- ${m.id} (${m.name}, ${m.type}, ${m.location}): Status=${m.status.toUpperCase()}, Health=${m.healthIndex}/100, Temp=${m.temperature}°C, Vib=${m.vibration}mm/s, Press=${m.pressure}bar, Speed=${m.rotationalSpeed}RPM | ML Failure=${failFlag}, Prob=${prob}%, Risk=${risk}, Anomaly=${anom}, Category="${condition}"`
    );
  }

  // Fleet Alerts
  lines.push('');
  lines.push(`--- Fleet Alerts (${ctx.alerts.length} total) ---`);
  if (ctx.alerts.length === 0) {
    lines.push('No active alerts.');
  } else {
    for (const a of ctx.alerts.slice(0, 12)) {
      lines.push(
        `- [${a.severity.toUpperCase()}${a.acknowledged ? ', ACK' : ''}] ${a.machineId} (${a.machineName}) · ${a.parameter}: ${a.reading} (limit ${a.threshold}) — ${a.message}`
      );
    }
  }

  // Fleet Root Cause & Maintenance Highlights
  lines.push('');
  lines.push(`--- Root Cause Findings (${ctx.rootCauses.length} assets, all probable until physically verified) ---`);
  if (ctx.rootCauses.length === 0) {
    lines.push('No abnormal root causes currently detected.');
  } else {
    for (const r of ctx.rootCauses.slice(0, 8)) {
      lines.push(
        `- ${r.machineId} (${r.machineName}, ${r.status.toUpperCase()}): Primary Probable Suspect="${r.primarySuspect}" | Confirmed=${r.confirmedCauses && r.confirmedCauses.length > 0 ? r.confirmedCauses.join('; ') : 'None (inspection required)'} | Summary: ${r.engineeringExplanation}`
      );
    }
  }

  lines.push('');
  lines.push(`--- Prioritized Maintenance Actions (${ctx.recommendations.length} tasks) ---`);
  if (ctx.recommendations.length === 0) {
    lines.push('No open maintenance actions.');
  } else {
    for (const rec of ctx.recommendations.slice(0, 10)) {
      lines.push(
        `- [${rec.priority.toUpperCase()} · ${rec.suggestedWindow} · ${rec.estimatedDowntimeHours}h downtime] ${rec.machineId} (${rec.machineName}): ${rec.title} — ${rec.actionSummary}`
      );
    }
  }

  return lines.join('\n');
}
