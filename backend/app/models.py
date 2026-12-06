"""Pydantic v2 request and response schemas with strict input validation."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MachineStatus = Literal["healthy", "attention", "critical"]
RiskLevel = Literal["low", "moderate", "high", "critical"]
MLRiskLabel = Literal["Low", "Medium", "High"]
MaintenancePriority = Literal["immediate", "scheduled", "preventive"]
TaskProgressStatus = Literal["pending", "in_progress", "completed"]


class SensorThresholdsSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    temperatureWarn: float = Field(default=78.0, ge=0.0, le=200.0)
    temperatureCrit: float = Field(default=90.0, ge=0.0, le=250.0)
    vibrationWarn: float = Field(default=4.5, ge=0.1, le=50.0)
    vibrationCrit: float = Field(default=7.1, ge=0.1, le=100.0)
    pressureMin: float = Field(default=4.5, ge=0.0, le=150.0)
    pressureMax: float = Field(default=9.5, ge=0.1, le=200.0)
    rpmNominal: float = Field(default=1500.0, ge=100.0, le=30000.0)
    rpmTolerancePct: float = Field(default=12.0, ge=1.0, le=50.0)


class MachineCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=2, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(..., min_length=2, max_length=120)
    type: str = Field(default="Industrial Asset", min_length=2, max_length=80)
    location: str = Field(default="Plant Floor", min_length=2, max_length=120)
    temperature: float = Field(..., ge=-40.0, le=250.0)
    vibration: float = Field(..., ge=0.0, le=100.0)
    pressure: float = Field(..., ge=0.0, le=200.0)
    rotationalSpeed: int = Field(..., ge=0, le=30000)
    airTemperatureK: float | None = Field(default=None, ge=250.0, le=360.0)
    processTemperatureK: float | None = Field(default=None, ge=260.0, le=380.0)
    torqueNm: float | None = Field(default=None, ge=0.0, le=150.0)
    toolWearMin: float | None = Field(default=None, ge=0.0, le=400.0)
    operatingHours: int = Field(default=0, ge=0, le=250000)
    lastMaintenanceDate: str = Field(default="2026-11-01", min_length=4, max_length=32)
    thresholds: SensorThresholdsSchema | None = None

    @field_validator("id", "name", "type", "location", mode="before")
    @classmethod
    def strip_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class MachineTelemetryResponse(BaseModel):
    id: str
    name: str
    type: str
    location: str
    temperature: float
    vibration: float
    pressure: float
    rotationalSpeed: int
    airTemperatureK: float | None = None
    processTemperatureK: float | None = None
    torqueNm: float | None = None
    toolWearMin: float | None = None
    operatingHours: int
    lastMaintenanceDate: str
    lastUpdated: str
    status: MachineStatus
    healthIndex: int
    thresholds: SensorThresholdsSchema
    source: Literal["sample", "uploaded", "api"]


class TimeSeriesPointResponse(BaseModel):
    timestamp: str
    temperature: float
    vibration: float
    pressure: float
    rotationalSpeed: int


class FleetSummaryResponse(BaseModel):
    total: int
    healthy: int
    attention: int
    critical: int
    averageHealthIndex: int


class FleetAlertResponse(BaseModel):
    id: str
    machineId: str
    machineName: str
    severity: Literal["attention", "critical"]
    parameter: Literal["Temperature", "Vibration", "Pressure", "Rotational Speed"]
    reading: str
    threshold: str
    message: str
    timestamp: str
    acknowledged: bool


class MLSensorInputsResponse(BaseModel):
    airTemperatureK: float
    processTemperatureK: float
    rotationalSpeedRpm: float
    torqueNm: float
    toolWearMin: float


class MLFeatureContributionResponse(BaseModel):
    feature: str
    value: float
    unit: str
    trainingRange: str
    trainingMean: float
    zScore: float
    direction: Literal["above_normal", "below_normal", "nominal"]
    severity: Literal["critical", "attention", "normal"]
    modelImportancePercent: float
    impactScore: float


class MLAnomalyDetectionResponse(BaseModel):
    isAnomaly: bool
    status: Literal["Anomalous", "Normal"]
    anomalyScore: float
    abnormalFeatureCount: int


class MLRootCausePayloadResponse(BaseModel):
    probableCauses: list[str]
    confirmedCauses: list[str]
    confirmationStatus: str
    confirmationNote: str
    derivedPhysics: dict[str, float]
    verificationSteps: list[str]
    failureProbabilityPercent: float


class MaintenanceRecommendationResponse(BaseModel):
    id: str
    machineId: str
    machineName: str
    title: str
    actionSummary: str
    priority: MaintenancePriority
    status: TaskProgressStatus
    estimatedDowntimeHours: float
    suggestedWindow: str
    preventiveTip: str
    relatedParameter: str
    failureCategory: str | None = None
    sourceMode: str | None = None


class PredictionRecordResponse(BaseModel):
    id: str
    machineId: str
    machineName: str
    evaluatedAt: str
    assessmentMode: Literal["ml_random_forest", "rule_baseline"] = "ml_random_forest"
    machineFailure: Literal["Yes", "No"] = "No"
    predictedCondition: str
    baselineRiskPercent: int
    failureProbability: float | None = None
    riskLevel: RiskLevel
    mlRiskLabel: MLRiskLabel = "Low"
    anomalyDetected: bool = False
    anomalyScore: float | None = None
    estimatedHorizonHours: int | None
    triggeringMetrics: list[str]
    sensorInputs: MLSensorInputsResponse | None = None
    abnormalFeatures: list[MLFeatureContributionResponse] = Field(default_factory=list)
    probableCauses: list[str] = Field(default_factory=list)
    confirmedCauses: list[str] = Field(default_factory=list)
    confirmationNote: str | None = None
    verificationSteps: list[str] = Field(default_factory=list)
    modelNote: str


class PredictEndpointResponse(BaseModel):
    evaluatedCount: int
    assessmentMode: Literal["ml_random_forest", "rule_baseline"] = "ml_random_forest"
    predictions: list[PredictionRecordResponse]
    alertsGenerated: int


class MLSensorPredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    airTemperatureK: float = Field(..., ge=250.0, le=360.0)
    processTemperatureK: float = Field(..., ge=260.0, le=380.0)
    rotationalSpeedRpm: float = Field(..., ge=100.0, le=10000.0)
    torqueNm: float = Field(..., ge=0.0, le=150.0)
    toolWearMin: float = Field(..., ge=0.0, le=400.0)
    machineId: str = Field(default="SENSOR-LIVE", min_length=2, max_length=32, pattern=r"^[A-Za-z0-9_-]+$")
    machineName: str = Field(default="Live AI4I Sensor Test", min_length=2, max_length=120)
    persistHistory: bool = False

    @field_validator("machineId", "machineName", mode="before")
    @classmethod
    def strip_sensor_text(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class MLSensorPredictionResponse(BaseModel):
    machineId: str
    machineName: str
    evaluatedAt: str
    modelVersion: str
    featureSource: str
    machineFailure: Literal["Yes", "No"]
    machineFailureFlag: bool
    failureProbability: float
    riskLevel: MLRiskLabel
    riskTier: RiskLevel
    predictedFailureCategory: str
    estimatedHorizonHours: int | None
    anomalyDetection: MLAnomalyDetectionResponse
    sensorInputs: MLSensorInputsResponse
    abnormalFeatures: list[MLFeatureContributionResponse]
    featureContributions: list[MLFeatureContributionResponse]
    rootCauseAnalysis: MLRootCausePayloadResponse
    maintenanceRecommendations: list[MaintenanceRecommendationResponse]


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    machineIds: list[str] | None = Field(default=None, max_length=200)
    persistHistory: bool = True

    @field_validator("machineIds")
    @classmethod
    def validate_machine_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        cleaned: list[str] = []
        for item in value:
            stripped = item.strip()
            if not stripped or len(stripped) > 32:
                raise ValueError("Invalid machine ID in prediction request.")
            cleaned.append(stripped)
        return cleaned


class ValidationIssueResponse(BaseModel):
    row: int
    field: str
    severity: Literal["error", "warning"]
    message: str


class UploadDatasetResponse(BaseModel):
    fileName: str
    fileSizeBytes: int
    totalRows: int
    validRows: int
    invalidRows: int
    columns: list[str]
    missingRequiredColumns: list[str]
    issues: list[ValidationIssueResponse]
    previewRows: list[MachineTelemetryResponse]
    isValid: bool
    persisted: bool
    ingestMode: Literal["preview", "merge", "replace"]


class AbnormalSensorDetailResponse(BaseModel):
    parameter: Literal["Temperature", "Vibration", "Pressure", "Rotational Speed"]
    currentValue: float
    unit: str
    nominalRange: str
    deviationPercent: int
    severity: Literal["attention", "critical"]


class RootCauseEntryResponse(BaseModel):
    id: str
    machineId: str
    machineName: str
    machineType: str
    status: MachineStatus
    primarySuspect: str
    possibleCauses: list[str]
    probableCauses: list[str] = Field(default_factory=list)
    confirmedCauses: list[str] = Field(default_factory=list)
    confirmationNote: str = (
        "Probable contributing factors are derived from trained ML models and sensor excursions. "
        "Confirmed root causes require physical technician verification."
    )
    anomalyDetected: bool = False
    anomalyScore: float | None = None
    predictedFailureCategory: str | None = None
    failureProbability: float | None = None
    mlRiskLabel: MLRiskLabel | None = None
    abnormalFeatures: list[MLFeatureContributionResponse] = Field(default_factory=list)
    abnormalSensors: list[AbnormalSensorDetailResponse]
    engineeringExplanation: str
    verificationSteps: list[str]


class DashboardResponse(BaseModel):
    summary: FleetSummaryResponse
    machines: list[MachineTelemetryResponse]
    alerts: list[FleetAlertResponse]
    sensorTrend24h: list[TimeSeriesPointResponse]
    predictions: list[PredictionRecordResponse] = Field(default_factory=list)
    rootCauses: list[RootCauseEntryResponse] = Field(default_factory=list)
    recommendations: list[MaintenanceRecommendationResponse] = Field(default_factory=list)
    mlModelVersion: str | None = None
    storageBackend: str


class ReportPayloadResponse(BaseModel):
    generatedAt: str
    summary: FleetSummaryResponse
    machines: list[MachineTelemetryResponse]
    predictions: list[PredictionRecordResponse]
    rootCauses: list[RootCauseEntryResponse]
    recommendations: list[MaintenanceRecommendationResponse]
    alerts: list[FleetAlertResponse]
    mlMetrics: dict[str, Any] | None = None
    diagnosticNote: str
