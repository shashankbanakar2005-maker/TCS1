import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_INDUSTRIAL_THRESHOLDS,
  computeFleetSummary,
  deriveAlertsFromMachines,
  deriveBaselinePredictions,
  deriveMaintenanceRecommendations,
  deriveRootCauseAnalyses,
  evaluateMachineSensors,
  normalizeHeaderKey,
  validateUploadedRows,
} from './diagnosticsEngine';
import { INITIAL_MACHINES } from '../data/sampleData';

test('evaluateMachineSensors classifies healthy, attention, and critical states accurately', () => {
  const healthy = evaluateMachineSensors({
    temperature: 58,
    vibration: 2.1,
    pressure: 6.8,
    rotationalSpeed: 1800,
    thresholds: DEFAULT_INDUSTRIAL_THRESHOLDS,
  });
  assert.equal(healthy.status, 'healthy');
  assert.equal(healthy.abnormalSensors.length, 0);
  assert.ok(healthy.healthIndex >= 85);

  const attention = evaluateMachineSensors({
    temperature: 82,
    vibration: 2.5,
    pressure: 6.5,
    rotationalSpeed: 1800,
    thresholds: DEFAULT_INDUSTRIAL_THRESHOLDS,
  });
  assert.equal(attention.status, 'attention');
  assert.equal(attention.abnormalSensors.length, 1);
  assert.equal(attention.abnormalSensors[0].parameter, 'Temperature');

  const critical = evaluateMachineSensors({
    temperature: 94,
    vibration: 8.2,
    pressure: 6.4,
    rotationalSpeed: 1800,
    thresholds: DEFAULT_INDUSTRIAL_THRESHOLDS,
  });
  assert.equal(critical.status, 'critical');
  assert.equal(critical.abnormalSensors.length, 2);
  assert.ok(critical.healthIndex <= 35);
});

test('computeFleetSummary totals match sample dataset counts', () => {
  const summary = computeFleetSummary(INITIAL_MACHINES);
  assert.equal(summary.total, INITIAL_MACHINES.length);
  assert.equal(summary.healthy + summary.attention + summary.critical, summary.total);
  assert.ok(summary.critical >= 2);
  assert.ok(summary.attention >= 2);
  assert.ok(summary.healthy >= 6);
});

test('deriveBaselinePredictions marks every record transparently as rule_baseline', () => {
  const preds = deriveBaselinePredictions(INITIAL_MACHINES);
  assert.equal(preds.length, INITIAL_MACHINES.length);
  for (const pred of preds) {
    assert.equal(pred.assessmentMode, 'rule_baseline');
    assert.ok(pred.baselineRiskPercent >= 0 && pred.baselineRiskPercent <= 100);
  }
  // Sorted descending by baselineRiskPercent
  assert.ok(preds[0].baselineRiskPercent >= preds[preds.length - 1].baselineRiskPercent);
});

test('deriveRootCauseAnalyses and alerts flag abnormal assets only', () => {
  const rca = deriveRootCauseAnalyses(INITIAL_MACHINES);
  const alerts = deriveAlertsFromMachines(INITIAL_MACHINES);
  const recs = deriveMaintenanceRecommendations(INITIAL_MACHINES);

  const abnormalCount = INITIAL_MACHINES.filter((m) => m.status !== 'healthy').length;
  assert.equal(rca.length, abnormalCount);
  assert.ok(alerts.length >= abnormalCount);
  assert.ok(recs.some((r) => r.priority === 'immediate'));
  assert.ok(recs.some((r) => r.priority === 'scheduled'));
});

test('normalizeHeaderKey and validateUploadedRows validate CSV schemas and catch invalid numeric values', () => {
  assert.equal(normalizeHeaderKey('Temperature (°C)'), 'temperature');
  assert.equal(normalizeHeaderKey('Vibration (mm/s)'), 'vibration');
  assert.equal(normalizeHeaderKey('RPM'), 'rotational_speed');

  const validResult = validateUploadedRows(
    [
      {
        'Machine ID': 'CNC-900',
        'Temperature (°C)': '92.5',
        'Vibration (mm/s)': '7.8',
        'Pressure (bar)': '6.4',
        'RPM': '1800',
      },
      {
        'Machine ID': 'PMP-901',
        'Temperature (°C)': '60.0',
        'Vibration (mm/s)': '1.9',
        'Pressure (bar)': '7.0',
        'RPM': '1795',
      },
    ],
    ['Machine ID', 'Temperature (°C)', 'Vibration (mm/s)', 'Pressure (bar)', 'RPM'],
    'telemetry.csv',
    512
  );

  assert.equal(validResult.isValid, true);
  assert.equal(validResult.validRows, 2);
  assert.equal(validResult.invalidRows, 0);
  assert.equal(validResult.previewRows[0].status, 'critical');
  assert.equal(validResult.previewRows[1].status, 'healthy');

  const missingColResult = validateUploadedRows(
    [{ machine_id: 'CNC-1', temperature: 70 }],
    ['machine_id', 'temperature'],
    'bad.csv',
    120
  );
  assert.equal(missingColResult.isValid, false);
  assert.ok(missingColResult.missingRequiredColumns.includes('vibration'));

  const badValuesResult = validateUploadedRows(
    [
      {
        machine_id: 'CNC-2',
        temperature: 'not-a-number',
        vibration: -4,
        pressure: 7,
        rotational_speed: 1800,
      },
    ],
    ['machine_id', 'temperature', 'vibration', 'pressure', 'rotational_speed'],
    'invalid_rows.csv',
    180
  );
  assert.equal(badValuesResult.isValid, false);
  assert.equal(badValuesResult.invalidRows, 1);
  assert.ok(badValuesResult.issues.length >= 2);
});
