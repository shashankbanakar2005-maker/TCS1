import type {
  AbnormalSensorDetail,
  FleetAlert,
  MachineStatus,
  MachineTelemetry,
  MaintenancePriority,
  MaintenanceRecommendation,
  ParsedDatasetResult,
  PredictionRecord,
  RiskLevel,
  RootCauseEntry,
  SensorThresholds,
  UploadedRowRaw,
  ValidationIssue,
} from '../types/maintenance';

export const DEFAULT_INDUSTRIAL_THRESHOLDS: SensorThresholds = {
  temperatureWarn: 78,
  temperatureCrit: 90,
  vibrationWarn: 4.5,
  vibrationCrit: 7.1,
  pressureMin: 4.5,
  pressureMax: 9.5,
  rpmNominal: 1800,
  rpmTolerancePct: 12,
};

export interface FleetSummary {
  total: number;
  healthy: number;
  attention: number;
  critical: number;
  averageHealthIndex: number;
}

/**
 * Evaluates a single machine's sensor readings against its OEM / ISO 10816 thresholds.
 * Returns deterministic status, health index (0-100), and explicit abnormal sensor excursions.
 */
export function evaluateMachineSensors(
  reading: Pick<
    MachineTelemetry,
    'temperature' | 'vibration' | 'pressure' | 'rotationalSpeed' | 'thresholds'
  >
): {
  status: MachineStatus;
  healthIndex: number;
  abnormalSensors: AbnormalSensorDetail[];
} {
  const { temperature, vibration, pressure, rotationalSpeed, thresholds } = reading;
  const abnormalSensors: AbnormalSensorDetail[] = [];
  let penalty = 0;

  // 1. Temperature evaluation
  if (temperature >= thresholds.temperatureCrit) {
    const dev = Math.round(((temperature - thresholds.temperatureWarn) / thresholds.temperatureWarn) * 100);
    abnormalSensors.push({
      parameter: 'Temperature',
      currentValue: temperature,
      unit: '°C',
      nominalRange: `< ${thresholds.temperatureWarn} °C`,
      deviationPercent: Math.max(1, dev),
      severity: 'critical',
    });
    penalty += 38;
  } else if (temperature >= thresholds.temperatureWarn) {
    const dev = Math.round(((temperature - thresholds.temperatureWarn) / thresholds.temperatureWarn) * 100);
    abnormalSensors.push({
      parameter: 'Temperature',
      currentValue: temperature,
      unit: '°C',
      nominalRange: `< ${thresholds.temperatureWarn} °C`,
      deviationPercent: Math.max(1, dev),
      severity: 'attention',
    });
    penalty += 18;
  }

  // 2. Vibration (ISO 10816 RMS velocity)
  if (vibration >= thresholds.vibrationCrit) {
    const dev = Math.round(((vibration - thresholds.vibrationWarn) / thresholds.vibrationWarn) * 100);
    abnormalSensors.push({
      parameter: 'Vibration',
      currentValue: vibration,
      unit: 'mm/s',
      nominalRange: `< ${thresholds.vibrationWarn} mm/s`,
      deviationPercent: Math.max(1, dev),
      severity: 'critical',
    });
    penalty += 40;
  } else if (vibration >= thresholds.vibrationWarn) {
    const dev = Math.round(((vibration - thresholds.vibrationWarn) / thresholds.vibrationWarn) * 100);
    abnormalSensors.push({
      parameter: 'Vibration',
      currentValue: vibration,
      unit: 'mm/s',
      nominalRange: `< ${thresholds.vibrationWarn} mm/s`,
      deviationPercent: Math.max(1, dev),
      severity: 'attention',
    });
    penalty += 19;
  }

  // 3. Pressure bounds
  if (pressure < thresholds.pressureMin || pressure > thresholds.pressureMax) {
    const isLow = pressure < thresholds.pressureMin;
    const bound = isLow ? thresholds.pressureMin : thresholds.pressureMax;
    const devPct = Math.round((Math.abs(pressure - bound) / bound) * 100);
    const severity: 'attention' | 'critical' = devPct >= 20 ? 'critical' : 'attention';
    abnormalSensors.push({
      parameter: 'Pressure',
      currentValue: pressure,
      unit: 'bar',
      nominalRange: `${thresholds.pressureMin}–${thresholds.pressureMax} bar`,
      deviationPercent: Math.max(1, devPct),
      severity,
    });
    penalty += severity === 'critical' ? 30 : 15;
  }

  // 4. Rotational Speed drift
  const rpmDriftPct =
    thresholds.rpmNominal > 0
      ? Math.round((Math.abs(rotationalSpeed - thresholds.rpmNominal) / thresholds.rpmNominal) * 100)
      : 0;
  if (rpmDriftPct > thresholds.rpmTolerancePct) {
    const severity: 'attention' | 'critical' =
      rpmDriftPct >= thresholds.rpmTolerancePct * 1.8 ? 'critical' : 'attention';
    const minRpm = Math.round(thresholds.rpmNominal * (1 - thresholds.rpmTolerancePct / 100));
    const maxRpm = Math.round(thresholds.rpmNominal * (1 + thresholds.rpmTolerancePct / 100));
    abnormalSensors.push({
      parameter: 'Rotational Speed',
      currentValue: rotationalSpeed,
      unit: 'RPM',
      nominalRange: `${minRpm}–${maxRpm} RPM`,
      deviationPercent: rpmDriftPct,
      severity,
    });
    penalty += severity === 'critical' ? 24 : 12;
  }

  const hasCritical = abnormalSensors.some((s) => s.severity === 'critical');
  const hasAttention = abnormalSensors.some((s) => s.severity === 'attention');

  let status: MachineStatus = 'healthy';
  if (hasCritical || penalty >= 45) {
    status = 'critical';
  } else if (hasAttention || penalty >= 15) {
    status = 'attention';
  }

  // Subtle baseline wear adjustment for healthy machines based on how close they are to warning limits
  if (abnormalSensors.length === 0) {
    const tempRatio = temperature / thresholds.temperatureWarn;
    const vibRatio = vibration / thresholds.vibrationWarn;
    const proximityPenalty = Math.round(Math.max(0, tempRatio - 0.65) * 18 + Math.max(0, vibRatio - 0.5) * 16);
    penalty += Math.min(12, proximityPenalty);
  }

  const healthIndex = Math.max(8, Math.min(100, 100 - penalty));

  return { status, healthIndex, abnormalSensors };
}

export function computeFleetSummary(machines: MachineTelemetry[]): FleetSummary {
  if (machines.length === 0) {
    return { total: 0, healthy: 0, attention: 0, critical: 0, averageHealthIndex: 0 };
  }

  let healthy = 0;
  let attention = 0;
  let critical = 0;
  let healthSum = 0;

  for (const m of machines) {
    if (m.status === 'healthy') healthy += 1;
    else if (m.status === 'attention') attention += 1;
    else critical += 1;
    healthSum += m.healthIndex;
  }

  return {
    total: machines.length,
    healthy,
    attention,
    critical,
    averageHealthIndex: Math.round(healthSum / machines.length),
  };
}

export function deriveAlertsFromMachines(machines: MachineTelemetry[]): FleetAlert[] {
  const alerts: FleetAlert[] = [];

  for (const machine of machines) {
    const { abnormalSensors } = evaluateMachineSensors(machine);
    for (const sensor of abnormalSensors) {
      alerts.push({
        id: `ALT-${machine.id}-${sensor.parameter.slice(0, 3).toUpperCase()}`,
        machineId: machine.id,
        machineName: machine.name,
        severity: sensor.severity,
        parameter: sensor.parameter,
        reading: `${sensor.currentValue} ${sensor.unit}`,
        threshold: sensor.nominalRange,
        message: `${sensor.parameter} measured at ${sensor.currentValue} ${sensor.unit} (nominal ${sensor.nominalRange})`,
        timestamp: machine.lastUpdated,
        acknowledged: false,
      });
    }
  }

  return alerts.sort((a, b) => {
    if (a.severity === b.severity) return a.machineId.localeCompare(b.machineId);
    return a.severity === 'critical' ? -1 : 1;
  });
}

/**
 * Generates deterministic threshold-based baseline risk assessments.
 * Explicitly labeled as rule_baseline (not live ML inference) until the FastAPI ML model is integrated.
 */
export function deriveBaselinePredictions(machines: MachineTelemetry[]): PredictionRecord[] {
  return machines
    .map((machine) => {
      const { abnormalSensors, healthIndex } = evaluateMachineSensors(machine);
      const baselineRiskPercent = Math.max(4, Math.min(96, 100 - healthIndex));

      let riskLevel: RiskLevel = 'low';
      if (baselineRiskPercent >= 65) riskLevel = 'critical';
      else if (baselineRiskPercent >= 40) riskLevel = 'high';
      else if (baselineRiskPercent >= 18) riskLevel = 'moderate';

      const params = abnormalSensors.map((s) => s.parameter);
      let predictedCondition = 'Operating within nominal OEM envelope';
      let estimatedHorizonHours: number | null = null;

      if (params.includes('Vibration') && params.includes('Temperature')) {
        predictedCondition = 'Bearing wear & thermal overload risk';
        estimatedHorizonHours = riskLevel === 'critical' ? 18 : 72;
      } else if (params.includes('Vibration')) {
        predictedCondition = 'Shaft misalignment or rotor imbalance risk';
        estimatedHorizonHours = riskLevel === 'critical' ? 24 : 96;
      } else if (params.includes('Temperature')) {
        predictedCondition = 'Lubrication degradation or cooling fault risk';
        estimatedHorizonHours = riskLevel === 'critical' ? 30 : 110;
      } else if (params.includes('Pressure')) {
        predictedCondition = 'Seal leakage or valve cavitation risk';
        estimatedHorizonHours = riskLevel === 'critical' ? 20 : 84;
      } else if (params.includes('Rotational Speed')) {
        predictedCondition = 'Drive slip or VFD load instability risk';
        estimatedHorizonHours = 120;
      }

      return {
        id: `BASE-${machine.id}`,
        machineId: machine.id,
        machineName: machine.name,
        evaluatedAt: machine.lastUpdated,
        assessmentMode: 'rule_baseline' as const,
        predictedCondition,
        baselineRiskPercent,
        riskLevel,
        estimatedHorizonHours,
        triggeringMetrics: params.length > 0 ? params : ['All sensors within limits'],
        modelNote:
          'Rule-based ISO/OEM threshold baseline. Connect FastAPI ML pipeline for trained probability inference.',
      };
    })
    .sort((a, b) => b.baselineRiskPercent - a.baselineRiskPercent);
}

/**
 * Produces deterministic Root Cause Analysis entries for any machine exhibiting abnormal sensor excursions.
 */
export function deriveRootCauseAnalyses(machines: MachineTelemetry[]): RootCauseEntry[] {
  const entries: RootCauseEntry[] = [];

  for (const machine of machines) {
    const { abnormalSensors, status } = evaluateMachineSensors(machine);
    if (abnormalSensors.length === 0) continue;

    const hasTemp = abnormalSensors.some((s) => s.parameter === 'Temperature');
    const hasVib = abnormalSensors.some((s) => s.parameter === 'Vibration');
    const hasPres = abnormalSensors.some((s) => s.parameter === 'Pressure');
    const hasRpm = abnormalSensors.some((s) => s.parameter === 'Rotational Speed');

    let primarySuspect = 'Multi-parameter mechanical degradation';
    const possibleCauses: string[] = [];
    const verificationSteps: string[] = [];
    let engineeringExplanation = '';

    if (hasVib && hasTemp) {
      primarySuspect = 'Rolling-element bearing fatigue or lubrication starvation';
      possibleCauses.push(
        'Degraded or insufficient bearing grease causing metal-to-metal friction and heat buildup',
        'Inner/outer raceway spalling generating elevated broadband RMS vibration',
        'Coupling misalignment transferring radial load into drive-end bearings'
      );
      verificationSteps.push(
        'Capture high-frequency vibration spectrum (FFT) to isolate bearing defect frequencies (BPFO/BPFI)',
        'Inspect bearing housing with an infrared thermal camera and sample lubricant for metal wear particles',
        'Verify shaft laser alignment tolerances during next planned stop'
      );
      engineeringExplanation = `${machine.name} (${machine.id}) exhibits concurrent thermal and vibration excursions (${machine.temperature} °C, ${machine.vibration} mm/s). Elevated friction inside rotating bearings typically manifests simultaneously as rising housing temperature and higher RMS vibration velocity.`;
    } else if (hasVib) {
      primarySuspect = 'Rotor imbalance, shaft misalignment, or structural looseness';
      possibleCauses.push(
        'Angular or parallel coupling misalignment between motor and driven shaft',
        'Mass imbalance from buildup or wear on impeller/spindle',
        'Loosened baseplate anchor bolts or worn elastomeric coupling inserts'
      );
      verificationSteps.push(
        'Check 1x and 2x RPM harmonics via handheld vibration analyzer',
        'Inspect mounting frame bolts, shims, and coupling spiders for mechanical play'
      );
      engineeringExplanation = `${machine.name} (${machine.id}) is measuring ${machine.vibration} mm/s RMS vibration against a nominal limit of < ${machine.thresholds.vibrationWarn} mm/s while thermal readings remain controlled (${machine.temperature} °C). This pattern points toward mechanical looseness, imbalance, or alignment drift rather than immediate lubricant seizure.`;
    } else if (hasTemp) {
      primarySuspect = 'Cooling circuit restriction or sustained overload';
      possibleCauses.push(
        'Fouled heat exchanger fins, clogged coolant strainer, or reduced coolant flow',
        'Operating above continuous rated load or elevated ambient intake temperature',
        'Aged lubricant viscosity breakdown reducing heat dissipation'
      );
      verificationSteps.push(
        'Verify differential temperature across cooling loop and inspect fan/coolant flow switches',
        'Audit motor current draw against nameplate full-load amps (FLA)'
      );
      engineeringExplanation = `${machine.name} (${machine.id}) reached ${machine.temperature} °C (warning threshold ${machine.thresholds.temperatureWarn} °C) without proportional mechanical vibration spikes. Isolated thermal rise most commonly indicates heat-rejection inefficiency or excessive electrical/process load.`;
    } else if (hasPres) {
      const isLow = machine.pressure < machine.thresholds.pressureMin;
      primarySuspect = isLow
        ? 'Suction starvation, seal leakage, or worn pump/valve internals'
        : 'Discharge line restriction or stuck pressure relief valve';
      possibleCauses.push(
        isLow
          ? 'Worn mechanical shaft seal or leaking manifold fittings reducing operating pressure'
          : 'Partially obstructed downstream filter, strainer, or throttling valve',
        isLow
          ? 'Upstream inlet strainer blockage causing cavitation'
          : 'Pressure regulator calibration drift or stuck relief actuator'
      );
      verificationSteps.push(
        'Inspect pressure gauges upstream and downstream of filters and check valves',
        'Perform visual seal inspection and test relief valve cracking pressure'
      );
      engineeringExplanation = `${machine.name} (${machine.id}) recorded ${machine.pressure} bar against its operating envelope of ${machine.thresholds.pressureMin}–${machine.thresholds.pressureMax} bar. Sustained pressure excursion accelerates seal wear and risks process instability.`;
    } else if (hasRpm) {
      primarySuspect = 'Variable frequency drive (VFD) slip or belt/transmission wear';
      possibleCauses.push(
        'VFD frequency command drift or torque-limiting foldback under heavy load',
        'Glazed or slack drive belts causing speed loss between motor and driven shaft'
      );
      verificationSteps.push(
        'Review VFD fault log and output current/frequency waveforms',
        'Measure belt tension and inspect sheaves for wear'
      );
      engineeringExplanation = `${machine.name} (${machine.id}) is running at ${machine.rotationalSpeed} RPM compared to its ${machine.thresholds.rpmNominal} RPM nominal setpoint. Speed deviation outside ±${machine.thresholds.rpmTolerancePct}% indicates power transmission slip or drive control limiting.`;
    }

    entries.push({
      id: `RCA-${machine.id}`,
      machineId: machine.id,
      machineName: machine.name,
      machineType: machine.type,
      status,
      primarySuspect,
      possibleCauses,
      abnormalSensors,
      engineeringExplanation,
      verificationSteps,
    });
  }

  return entries.sort((a, b) => (a.status === 'critical' ? -1 : b.status === 'critical' ? 1 : 0));
}

export function deriveMaintenanceRecommendations(
  machines: MachineTelemetry[]
): MaintenanceRecommendation[] {
  const recommendations: MaintenanceRecommendation[] = [];

  for (const machine of machines) {
    const { abnormalSensors, status } = evaluateMachineSensors(machine);

    if (status === 'critical') {
      const topParam = abnormalSensors[0]?.parameter ?? 'General Inspection';
      recommendations.push({
        id: `MNT-${machine.id}-CRIT`,
        machineId: machine.id,
        machineName: machine.name,
        title: `Immediate ${topParam.toLowerCase()} fault inspection & corrective service`,
        actionSummary: `Schedule controlled shutdown for ${machine.name} (${machine.id}). Inspect affected ${abnormalSensors
          .map((s) => s.parameter.toLowerCase())
          .join(' and ')} assemblies, verify clearances, and replace worn wear-parts before returning to production.`,
        priority: 'immediate',
        status: 'pending',
        estimatedDowntimeHours: 4.5,
        suggestedWindow: 'Within 12–24 hours',
        preventiveTip: 'Add continuous condition-monitoring alert escalation and verify lubrication replenishment cycle.',
        relatedParameter: abnormalSensors.map((s) => s.parameter).join(' / '),
      });
    } else if (status === 'attention') {
      const topParam = abnormalSensors[0]?.parameter ?? 'Sensor Drift';
      recommendations.push({
        id: `MNT-${machine.id}-ATTN`,
        machineId: machine.id,
        machineName: machine.name,
        title: `Targeted ${topParam.toLowerCase()} diagnostic & alignment check`,
        actionSummary: `Plan diagnostic inspection during the upcoming shift changeover for ${machine.name} (${machine.id}). Confirm sensor calibration, check cooling/lubrication lines, and re-baseline operating tolerances.`,
        priority: 'scheduled',
        status: 'pending',
        estimatedDowntimeHours: 2.0,
        suggestedWindow: 'Within 3–5 days',
        preventiveTip: 'Trend daily sensor deltas across shifts to catch progressive wear before reaching critical thresholds.',
        relatedParameter: abnormalSensors.map((s) => s.parameter).join(' / '),
      });
    } else if (machine.operatingHours >= 4500) {
      recommendations.push({
        id: `MNT-${machine.id}-PREV`,
        machineId: machine.id,
        machineName: machine.name,
        title: 'Routine 5,000-hour preventive service & oil analysis',
        actionSummary: `${machine.name} (${machine.id}) is healthy but approaching ${machine.operatingHours.toLocaleString()} cumulative operating hours. Collect oil/grease sample, clean intake filters, and torque structural fasteners.`,
        priority: 'preventive',
        status: 'pending',
        estimatedDowntimeHours: 1.5,
        suggestedWindow: 'Next monthly PM window',
        preventiveTip: 'Maintain consistent oil sampling every 2,500 operating hours to track wear-metal baselines.',
        relatedParameter: 'Operating Hours',
      });
    }
  }

  const priorityRank: Record<MaintenancePriority, number> = {
    immediate: 0,
    scheduled: 1,
    preventive: 2,
  };

  return recommendations.sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);
}

const REQUIRED_COLUMNS = [
  'machine_id',
  'temperature',
  'vibration',
  'pressure',
  'rotational_speed',
] as const;

/**
 * Normalizes column header keys (case-insensitive, strips units/spaces) and validates uploaded rows.
 */
export function normalizeHeaderKey(rawHeader: string): string {
  const cleaned = rawHeader
    .trim()
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (['machineid', 'machine', 'asset_id', 'id', 'machine_id'].includes(cleaned)) return 'machine_id';
  if (['name', 'machine_name', 'asset_name'].includes(cleaned)) return 'machine_name';
  if (['type', 'machine_type', 'category', 'equipment_type'].includes(cleaned)) return 'machine_type';
  if (['location', 'zone', 'bay', 'plant_area'].includes(cleaned)) return 'location';
  if (['temp', 'temperature', 'temperature_c', 'temp_c'].includes(cleaned)) return 'temperature';
  if (['vib', 'vibration', 'vibration_mm_s', 'vibration_rms'].includes(cleaned)) return 'vibration';
  if (['press', 'pressure', 'pressure_bar'].includes(cleaned)) return 'pressure';
  if (['rpm', 'speed', 'rotational_speed', 'rotational_speed_rpm'].includes(cleaned)) return 'rotational_speed';

  return cleaned;
}

export function validateUploadedRows(
  rawRows: UploadedRowRaw[],
  rawColumns: string[],
  fileName: string,
  fileSizeBytes: number
): ParsedDatasetResult {
  const normalizedColMap = new Map<string, string>();
  const normalizedColumns: string[] = [];

  for (const col of rawColumns) {
    const norm = normalizeHeaderKey(col);
    normalizedColMap.set(col, norm);
    if (!normalizedColumns.includes(norm)) {
      normalizedColumns.push(norm);
    }
  }

  const missingRequiredColumns = REQUIRED_COLUMNS.filter(
    (req) => !normalizedColumns.includes(req)
  );

  const issues: ValidationIssue[] = [];
  const previewRows: MachineTelemetry[] = [];

  if (rawRows.length === 0) {
    issues.push({
      row: 0,
      field: 'file',
      severity: 'error',
      message: 'Dataset contains no data rows.',
    });
  }

  if (missingRequiredColumns.length > 0) {
    issues.push({
      row: 1,
      field: missingRequiredColumns.join(', '),
      severity: 'error',
      message: `Missing required columns: ${missingRequiredColumns.join(', ')}`,
    });
  }

  let invalidRows = 0;

  if (missingRequiredColumns.length === 0) {
    rawRows.forEach((rawRow, idx) => {
      const rowNum = idx + 2; // 1-indexed + header row
      const mapped: Record<string, unknown> = {};
      for (const [origKey, val] of Object.entries(rawRow)) {
        const normKey = normalizedColMap.get(origKey) ?? normalizeHeaderKey(origKey);
        mapped[normKey] = val;
      }

      const idRaw = String(mapped.machine_id ?? '').trim();
      const temp = Number(mapped.temperature);
      const vib = Number(mapped.vibration);
      const pres = Number(mapped.pressure);
      const rpm = Number(mapped.rotational_speed);

      let rowHasError = false;

      if (!idRaw) {
        issues.push({ row: rowNum, field: 'machine_id', severity: 'error', message: 'Machine ID is empty.' });
        rowHasError = true;
      }
      if (!Number.isFinite(temp) || temp < -40 || temp > 250) {
        issues.push({
          row: rowNum,
          field: 'temperature',
          severity: 'error',
          message: `Temperature "${mapped.temperature}" must be a number between -40 and 250 °C.`,
        });
        rowHasError = true;
      }
      if (!Number.isFinite(vib) || vib < 0 || vib > 100) {
        issues.push({
          row: rowNum,
          field: 'vibration',
          severity: 'error',
          message: `Vibration "${mapped.vibration}" must be a number between 0 and 100 mm/s.`,
        });
        rowHasError = true;
      }
      if (!Number.isFinite(pres) || pres < 0 || pres > 200) {
        issues.push({
          row: rowNum,
          field: 'pressure',
          severity: 'error',
          message: `Pressure "${mapped.pressure}" must be a number between 0 and 200 bar.`,
        });
        rowHasError = true;
      }
      if (!Number.isFinite(rpm) || rpm < 0 || rpm > 30000) {
        issues.push({
          row: rowNum,
          field: 'rotational_speed',
          severity: 'error',
          message: `Rotational speed "${mapped.rotational_speed}" must be a number between 0 and 30,000 RPM.`,
        });
        rowHasError = true;
      }

      if (rowHasError) {
        invalidRows += 1;
        return;
      }

      const thresholds: SensorThresholds = {
        ...DEFAULT_INDUSTRIAL_THRESHOLDS,
        rpmNominal: rpm > 3200 ? 3600 : rpm < 900 ? 750 : 1800,
      };

      const evaluation = evaluateMachineSensors({
        temperature: temp,
        vibration: vib,
        pressure: pres,
        rotationalSpeed: rpm,
        thresholds,
      });

      previewRows.push({
        id: idRaw,
        name: String(mapped.machine_name || `${idRaw} Unit`).trim(),
        type: String(mapped.machine_type || 'Industrial Asset').trim(),
        location: String(mapped.location || 'Uploaded Dataset').trim(),
        temperature: Number(temp.toFixed(1)),
        vibration: Number(vib.toFixed(2)),
        pressure: Number(pres.toFixed(2)),
        rotationalSpeed: Math.round(rpm),
        operatingHours: 3200,
        lastMaintenanceDate: '2026-10-15',
        lastUpdated: 'Just uploaded',
        status: evaluation.status,
        healthIndex: evaluation.healthIndex,
        thresholds,
        source: 'uploaded',
      });
    });
  }

  const isValid = missingRequiredColumns.length === 0 && previewRows.length > 0;

  return {
    fileName,
    fileSizeBytes,
    totalRows: rawRows.length,
    validRows: previewRows.length,
    invalidRows,
    columns: normalizedColumns,
    missingRequiredColumns: [...missingRequiredColumns],
    issues,
    previewRows,
    isValid,
  };
}
