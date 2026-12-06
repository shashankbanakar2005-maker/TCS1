export type PageId =
  | 'dashboard'
  | 'monitoring'
  | 'upload'
  | 'predictions'
  | 'rca'
  | 'maintenance'
  | 'assistant'
  | 'reports';

export type MachineStatus = 'healthy' | 'attention' | 'critical';

export type RiskLevel = 'low' | 'moderate' | 'high' | 'critical';

export type MLRiskLabel = 'Low' | 'Medium' | 'High';

export type MaintenancePriority = 'immediate' | 'scheduled' | 'preventive';

export type TaskProgressStatus = 'pending' | 'in_progress' | 'completed';

export interface SensorThresholds {
  temperatureWarn: number; // °C
  temperatureCrit: number; // °C
  vibrationWarn: number;   // mm/s RMS
  vibrationCrit: number;   // mm/s RMS
  pressureMin: number;     // bar
  pressureMax: number;     // bar
  rpmNominal: number;      // RPM
  rpmTolerancePct: number; // %
}

export interface MachineTelemetry {
  id: string;
  name: string;
  type: string;
  location: string;
  temperature: number;     // °C
  vibration: number;       // mm/s RMS
  pressure: number;        // bar
  rotationalSpeed: number; // RPM
  airTemperatureK?: number;
  processTemperatureK?: number;
  torqueNm?: number;
  toolWearMin?: number;
  operatingHours: number;
  lastMaintenanceDate: string;
  lastUpdated: string;
  status: MachineStatus;
  healthIndex: number;
  thresholds: SensorThresholds;
  source: 'sample' | 'uploaded' | 'api';
}

export interface TimeSeriesPoint {
  timestamp: string;
  temperature: number;
  vibration: number;
  pressure: number;
  rotationalSpeed: number;
}

export interface FleetAlert {
  id: string;
  machineId: string;
  machineName: string;
  severity: 'attention' | 'critical';
  parameter: 'Temperature' | 'Vibration' | 'Pressure' | 'Rotational Speed';
  reading: string;
  threshold: string;
  message: string;
  timestamp: string;
  acknowledged: boolean;
}

export interface MLSensorInputs {
  airTemperatureK: number;
  processTemperatureK: number;
  rotationalSpeedRpm: number;
  torqueNm: number;
  toolWearMin: number;
}

export interface MLFeatureContribution {
  feature: string;
  value: number;
  unit: string;
  trainingRange: string;
  trainingMean: number;
  zScore: number;
  direction: 'above_normal' | 'below_normal' | 'nominal';
  severity: 'critical' | 'attention' | 'normal';
  modelImportancePercent: number;
  impactScore: number;
}

export interface MLAnomalyDetection {
  isAnomaly: boolean;
  status: 'Anomalous' | 'Normal';
  anomalyScore: number;
  abnormalFeatureCount: number;
}

export interface MLRootCausePayload {
  probableCauses: string[];
  confirmedCauses: string[];
  confirmationStatus: string;
  confirmationNote: string;
  derivedPhysics: {
    temperatureDeltaK: number;
    mechanicalPowerW: number;
    overstrainIndexMinNm: number;
  };
  verificationSteps: string[];
  failureProbabilityPercent: number;
}

export interface MLModelMetrics {
  modelVersion: string;
  trainedAt: string;
  randomState: number;
  dataset: {
    datasetName: string;
    datasetFile: string;
    rawRows: number;
    cleanedRows: number;
    missingValuesDetected: number;
    missingValueStrategy: string;
    duplicatesRemoved: number;
    selectedFeatures: string[];
    excludedLeakageColumns: string[];
    trainSamples: number;
    testSamples: number;
    testSplitRatio: number;
    classDistribution: {
      totalNoFailure: number;
      totalFailure: number;
      failureRatePercent: number;
      trainFailures: number;
      testFailures: number;
      imbalanceHandling: string;
    };
  };
  failureModel: {
    algorithm: string;
    metrics: {
      accuracy: number;
      precision: number;
      recall: number;
      f1Score: number;
      rocAuc: number;
      confusionMatrix: {
        labels: string[];
        matrix: number[][];
        trueNegatives: number;
        falsePositives: number;
        falseNegatives: number;
        truePositives: number;
      };
    };
    categoryClassifierAccuracy: number;
    featureImportances: Array<{
      feature: string;
      key: string;
      importance: number;
      importancePercent: number;
    }>;
    riskThresholds: {
      low: string;
      medium: string;
      high: string;
    };
  };
  anomalyModel: {
    algorithm: string;
    metrics: {
      contamination: number;
      testAnomaliesFlagged: number;
      testAnomalyRatePercent: number;
      failuresCapturedByAnomalyDetector: number;
      totalTestFailures: number;
      failureAnomalyOverlapPercent: number;
      meanDecisionScore: number;
    };
  };
}

export interface MLSensorPredictionResult {
  machineId: string;
  machineName: string;
  evaluatedAt: string;
  modelVersion: string;
  featureSource: string;
  machineFailure: 'Yes' | 'No';
  machineFailureFlag: boolean;
  failureProbability: number;
  riskLevel: MLRiskLabel;
  riskTier: RiskLevel;
  predictedFailureCategory: string;
  estimatedHorizonHours: number | null;
  anomalyDetection: MLAnomalyDetection;
  sensorInputs: MLSensorInputs;
  abnormalFeatures: MLFeatureContribution[];
  featureContributions: MLFeatureContribution[];
  rootCauseAnalysis: MLRootCausePayload;
  maintenanceRecommendations: MaintenanceRecommendation[];
}

export interface PredictionRecord {
  id: string;
  machineId: string;
  machineName: string;
  evaluatedAt: string;
  assessmentMode: 'ml_random_forest' | 'rule_baseline';
  machineFailure?: 'Yes' | 'No';
  predictedCondition: string;
  baselineRiskPercent: number;
  failureProbability?: number;
  riskLevel: RiskLevel;
  mlRiskLabel?: MLRiskLabel;
  anomalyDetected?: boolean;
  anomalyScore?: number | null;
  estimatedHorizonHours: number | null;
  triggeringMetrics: string[];
  sensorInputs?: MLSensorInputs | null;
  abnormalFeatures?: MLFeatureContribution[];
  probableCauses?: string[];
  confirmedCauses?: string[];
  confirmationNote?: string | null;
  verificationSteps?: string[];
  modelNote: string;
}

export interface AbnormalSensorDetail {
  parameter: 'Temperature' | 'Vibration' | 'Pressure' | 'Rotational Speed';
  currentValue: number;
  unit: string;
  nominalRange: string;
  deviationPercent: number;
  severity: 'attention' | 'critical';
}

export interface RootCauseEntry {
  id: string;
  machineId: string;
  machineName: string;
  machineType: string;
  status: MachineStatus;
  primarySuspect: string;
  possibleCauses: string[];
  probableCauses?: string[];
  confirmedCauses?: string[];
  confirmationNote?: string;
  anomalyDetected?: boolean;
  anomalyScore?: number | null;
  predictedFailureCategory?: string | null;
  failureProbability?: number | null;
  mlRiskLabel?: MLRiskLabel | null;
  abnormalFeatures?: MLFeatureContribution[];
  abnormalSensors: AbnormalSensorDetail[];
  engineeringExplanation: string;
  verificationSteps: string[];
}

export interface MaintenanceRecommendation {
  id: string;
  machineId: string;
  machineName: string;
  title: string;
  actionSummary: string;
  priority: MaintenancePriority;
  status: TaskProgressStatus;
  estimatedDowntimeHours: number;
  suggestedWindow: string;
  preventiveTip: string;
  relatedParameter: string;
  failureCategory?: string | null;
  sourceMode?: string | null;
}

export interface UploadedRowRaw {
  machine_id?: string | number;
  machine_name?: string;
  machine_type?: string;
  location?: string;
  temperature?: string | number;
  vibration?: string | number;
  pressure?: string | number;
  rotational_speed?: string | number;
  [key: string]: unknown;
}

export interface ValidationIssue {
  row: number;
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface ParsedDatasetResult {
  fileName: string;
  fileSizeBytes: number;
  totalRows: number;
  validRows: number;
  invalidRows: number;
  columns: string[];
  missingRequiredColumns: string[];
  issues: ValidationIssue[];
  previewRows: MachineTelemetry[];
  isValid: boolean;
}

export interface ReportConfig {
  title: string;
  scope: 'executive' | 'diagnostics' | 'maintenance' | 'complete';
  includeHealthyMachines: boolean;
  includeSensorTables: boolean;
  includeRootCause: boolean;
  includeMaintenancePlan: boolean;
  preparedBy: string;
  facilityName: string;
}
