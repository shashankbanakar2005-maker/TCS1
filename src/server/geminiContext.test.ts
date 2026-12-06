import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAssistantSystemInstruction,
  buildGroundedContextDocument,
  validateChatPayload,
  type LiveFleetContextPayload,
} from './geminiContext.ts';

const SAMPLE_CONTEXT: LiveFleetContextPayload = {
  summary: {
    total: 2,
    healthy: 1,
    attention: 0,
    critical: 1,
    averageHealthIndex: 62,
  },
  storageBackend: 'mongomock',
  machines: [
    {
      id: 'CNC-104',
      name: '5-Axis CNC Spindle #4',
      type: 'CNC Mill',
      location: 'Bay A',
      temperature: 94.2,
      vibration: 8.6,
      pressure: 6.2,
      rotationalSpeed: 2890,
      airTemperatureK: 302.5,
      processTemperatureK: 311.8,
      torqueNm: 64.2,
      toolWearMin: 215,
      operatingHours: 4820,
      lastMaintenanceDate: '2026-09-10',
      status: 'critical',
      healthIndex: 28,
    },
    {
      id: 'PMP-201',
      name: 'Coolant Feed Pump #1',
      type: 'Centrifugal Pump',
      location: 'Bay B',
      temperature: 54.0,
      vibration: 1.8,
      pressure: 5.1,
      rotationalSpeed: 1795,
      operatingHours: 2100,
      lastMaintenanceDate: '2026-10-20',
      status: 'healthy',
      healthIndex: 96,
    },
  ],
  predictions: [
    {
      machineId: 'CNC-104',
      machineName: '5-Axis CNC Spindle #4',
      evaluatedAt: '2026-12-06T08:00:00Z',
      assessmentMode: 'ml_random_forest',
      machineFailure: 'Yes',
      predictedCondition: 'Overstrain Failure (OSF)',
      baselineRiskPercent: 86.4,
      failureProbability: 86.4,
      riskLevel: 'critical',
      mlRiskLabel: 'High',
      anomalyDetected: true,
      anomalyScore: -0.142,
      probableCauses: ['Elevated torque combined with high tool wear'],
      confirmedCauses: [],
      confirmationNote: 'Predicted by ML model; physical inspection required to confirm.',
    },
  ],
  alerts: [
    {
      id: 'ALT-1',
      machineId: 'CNC-104',
      machineName: '5-Axis CNC Spindle #4',
      severity: 'critical',
      parameter: 'Temperature',
      reading: '94.2 °C',
      threshold: '85 °C',
      message: 'Spindle thermal threshold exceeded.',
      acknowledged: false,
    },
  ],
  rootCauses: [
    {
      machineId: 'CNC-104',
      machineName: '5-Axis CNC Spindle #4',
      status: 'critical',
      primarySuspect: 'Overstrain & Bearing Friction (Probable)',
      probableCauses: ['Elevated torque and tool wear'],
      confirmedCauses: [],
      engineeringExplanation: 'High torque and advanced tool wear correlate with overstrain risk.',
      verificationSteps: ['Inspect spindle bearings and cutting insert wear'],
    },
  ],
  recommendations: [
    {
      machineId: 'CNC-104',
      machineName: '5-Axis CNC Spindle #4',
      title: 'Inspect Spindle Bearing & Replace Cutting Tool',
      actionSummary: 'Schedule immediate shutdown to inspect tool wear and bearing clearances.',
      priority: 'immediate',
      status: 'pending',
      estimatedDowntimeHours: 3.5,
      suggestedWindow: 'Within 4 hours',
      preventiveTip: 'Track tool wear below 180 min intervals.',
      relatedParameter: 'Torque / Tool Wear',
      failureCategory: 'Overstrain Failure (OSF)',
    },
  ],
  mlMetrics: {
    modelVersion: 'ai4i2020-rf-if-v1',
    dataset: {
      datasetName: 'UCI AI4I 2020 Predictive Maintenance Dataset',
      cleanedRows: 10000,
    },
    failureModel: {
      metrics: {
        accuracy: 0.9845,
        precision: 0.8491,
        recall: 0.6618,
        f1Score: 0.7438,
        rocAuc: 0.9672,
      },
      featureImportances: [
        { feature: 'Torque [Nm]', importancePercent: 32.1 },
        { feature: 'Rotational speed [rpm]', importancePercent: 25.4 },
      ],
    },
    anomalyModel: {
      metrics: {
        testAnomalyRatePercent: 5.1,
        failureAnomalyOverlapPercent: 72.1,
      },
    },
  },
};

test('validateChatPayload rejects invalid payloads and trims valid requests', () => {
  const emptyRes = validateChatPayload({ message: '   ' });
  assert.equal(emptyRes.ok, false);

  const overlongRes = validateChatPayload({ message: 'x'.repeat(2005) });
  assert.equal(overlongRes.ok, false);

  const validRes = validateChatPayload({
    message: '  Why is CNC-104 flagged at high risk?  ',
    machineId: 'CNC-104',
    history: [
      { role: 'user', text: 'Hello' },
      { role: 'assistant', text: 'Hi there' },
      { role: 'invalid', text: 'skip me' },
    ],
  });
  assert.equal(validRes.ok, true);
  if (validRes.ok) {
    assert.equal(validRes.data.message, 'Why is CNC-104 flagged at high risk?');
    assert.equal(validRes.data.machineId, 'CNC-104');
    assert.equal(validRes.data.history.length, 2);
  }
});

test('buildGroundedContextDocument embeds live telemetry, ML prediction, and probable-vs-confirmed status', () => {
  const doc = buildGroundedContextDocument(SAMPLE_CONTEXT, 'CNC-104', {
    title: 'Weekly Plant Reliability Report',
    scope: 'complete',
    facilityName: 'North Plant',
    preparedBy: 'Reliability Team',
    includeHealthyMachines: true,
    includeSensorTables: true,
    includeRootCause: true,
    includeMaintenancePlan: true,
  });

  assert.match(doc, /SELECTED FOCUS MACHINE: CNC-104/);
  assert.match(doc, /Temperature=94\.2 °C/);
  assert.match(doc, /Failure Probability=86\.4%/);
  assert.match(doc, /Anomaly Detected=Yes \(Anomalous\)/);
  assert.match(doc, /None confirmed yet \(physical inspection required\)/);
  assert.match(doc, /Weekly Plant Reliability Report/);
  assert.match(doc, /Accuracy=98\.45%/);
});

test('buildAssistantSystemInstruction enforces non-fabrication and probable-vs-confirmed separation', () => {
  const instruction = buildAssistantSystemInstruction();
  assert.match(instruction, /NEVER invent, estimate, or hallucinate sensor numbers/i);
  assert.match(instruction, /NEVER claim that a machine failure or root cause is confirmed/i);
  assert.match(instruction, /probable\/predicted causes from confirmed causes/i);
});
