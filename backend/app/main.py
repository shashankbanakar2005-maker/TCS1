"""FastAPI application entry point for Predictive Maintenance Copilot."""

from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator, Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pymongo.errors import PyMongoError

from ml.prediction_service import ml_service

from .analytics import (
    build_fleet_trend_24h,
    compute_fleet_summary,
    derive_ml_enriched_maintenance,
    derive_ml_enriched_root_causes,
    derive_ml_predictions,
    parse_and_validate_upload_bytes,
    utc_now_label,
)
from .config import get_settings
from .database import MongoRepository
from .models import (
    DashboardResponse,
    FleetAlertResponse,
    MLSensorPredictionResponse,
    MLSensorPredictRequest,
    MachineCreateRequest,
    MachineTelemetryResponse,
    PredictEndpointResponse,
    PredictionRecordResponse,
    PredictionRequest,
    ReportPayloadResponse,
    UploadDatasetResponse,
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("predictive_maintenance.api")

settings = get_settings()
repo = MongoRepository(settings)


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    ml_service.ensure_loaded()
    repo.connect()
    try:
        yield
    finally:
        repo.close()


app = FastAPI(
    title="Predictive Maintenance Copilot API",
    description=(
        "FastAPI + MongoDB + scikit-learn ML backend for industrial sensor telemetry, "
        "AI4I 2020 Random Forest failure prediction, Isolation Forest anomaly detection, "
        "probable vs confirmed root cause analysis, maintenance recommendations, and PDF reports."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

# Explicit CORS allowlist configured via environment variables
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "X-Requested-With"],
)


# --- Structured Global Exception Handlers ---
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request, exc: RequestValidationError
) -> JSONResponse:
    details = [
        {
            "field": ".".join(str(loc) for loc in err.get("loc", [])),
            "message": err.get("msg", "Invalid input"),
        }
        for err in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content={
            "error": "Validation Error",
            "message": "Request payload failed input validation.",
            "details": details,
        },
    )


@app.exception_handler(PyMongoError)
async def pymongo_exception_handler(_request: Request, exc: PyMongoError) -> JSONResponse:
    logger.exception("MongoDB operation failed: %s", type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "error": "Database Error",
            "message": "Database operation could not be completed. Check MongoDB connectivity.",
        },
    )


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": "Request Error",
            "message": exc.detail if isinstance(exc.detail, str) else "Request failed.",
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled server exception: %s", type(exc).__name__)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": "Internal Server Error",
            "message": "An unexpected error occurred while processing the request.",
        },
    )


# --- System & ML Metadata Endpoints ---
@app.get("/api/health", tags=["System"])
def health_check() -> dict[str, str]:
    meta = ml_service.get_metadata()
    return {
        "status": "ok",
        "storageBackend": repo.storage_backend,
        "mlModelVersion": str(meta.get("modelVersion", "ai4i-rf-iso-v1.0")),
        "timestamp": utc_now_label(),
    }


@app.get("/api/ml/metrics", tags=["Machine Learning"])
def get_ml_model_metrics() -> dict[str, Any]:
    """Return held-out test evaluation metrics, confusion matrix, and Isolation Forest stats."""
    return ml_service.get_metadata()


@app.post(
    "/api/ml/predict-sensor",
    response_model=MLSensorPredictionResponse,
    tags=["Machine Learning"],
)
def predict_single_sensor_vector(payload: MLSensorPredictRequest) -> dict[str, Any]:
    """Run trained Random Forest & Isolation Forest directly on 5 AI4I 2020 sensor features."""
    result = ml_service.predict_from_ai4i_sensors(
        air_temperature_k=payload.airTemperatureK,
        process_temperature_k=payload.processTemperatureK,
        rotational_speed_rpm=payload.rotationalSpeedRpm,
        torque_nm=payload.torqueNm,
        tool_wear_min=payload.toolWearMin,
        machine_id=payload.machineId,
        machine_name=payload.machineName,
        feature_source="direct_ai4i_sensor_input",
    )

    if payload.persistHistory:
        record = {
            "id": f"ML-LIVE-{int(time.time() * 1000)}-{payload.machineId}",
            "machineId": payload.machineId,
            "machineName": payload.machineName,
            "evaluatedAt": result["evaluatedAt"],
            "assessmentMode": "ml_random_forest",
            "machineFailure": result["machineFailure"],
            "predictedCondition": (
                result["predictedFailureCategory"]
                if result["predictedFailureCategory"] != "No Failure"
                else "Operating within nominal ML envelope"
            ),
            "baselineRiskPercent": int(round(result["failureProbability"])),
            "failureProbability": result["failureProbability"],
            "riskLevel": result["riskTier"],
            "mlRiskLabel": result["riskLevel"],
            "anomalyDetected": result["anomalyDetection"]["isAnomaly"],
            "anomalyScore": result["anomalyDetection"]["anomalyScore"],
            "estimatedHorizonHours": result["estimatedHorizonHours"],
            "triggeringMetrics": [
                f"{f['feature']} ({f['value']} {f['unit']})"
                for f in result["abnormalFeatures"][:3]
            ]
            or ["All AI4I sensor channels within training bounds"],
            "sensorInputs": result["sensorInputs"],
            "abnormalFeatures": result["abnormalFeatures"],
            "probableCauses": result["rootCauseAnalysis"]["probableCauses"],
            "confirmedCauses": result["rootCauseAnalysis"]["confirmedCauses"],
            "confirmationNote": result["rootCauseAnalysis"]["confirmationNote"],
            "verificationSteps": result["rootCauseAnalysis"]["verificationSteps"],
            "modelNote": (
                f"Direct AI4I sensor inference from trained RandomForestClassifier & IsolationForest "
                f"({result['modelVersion']})."
            ),
        }
        repo.store_predictions([record])

    return result


# --- Fleet & Operational Endpoints ---
@app.get("/api/dashboard", response_model=DashboardResponse, tags=["Dashboard"])
def get_dashboard() -> dict[str, Any]:
    machines = repo.list_machines()
    alerts = repo.list_alerts()
    summary = compute_fleet_summary(machines)
    trend = build_fleet_trend_24h(machines)
    ml_predictions = derive_ml_predictions(machines)
    root_causes = derive_ml_enriched_root_causes(machines, ml_predictions)
    recommendations = derive_ml_enriched_maintenance(machines, ml_predictions)
    meta = ml_service.get_metadata()

    return {
        "summary": summary,
        "machines": machines,
        "alerts": alerts,
        "sensorTrend24h": trend,
        "predictions": ml_predictions,
        "rootCauses": root_causes,
        "recommendations": recommendations,
        "mlModelVersion": str(meta.get("modelVersion", "ai4i-rf-iso-v1.0")),
        "storageBackend": repo.storage_backend,
    }


@app.get("/api/machines", response_model=list[MachineTelemetryResponse], tags=["Machines"])
def get_machines(
    status_filter: Literal["healthy", "attention", "critical"] | None = Query(
        default=None, alias="status"
    ),
) -> list[dict[str, Any]]:
    return repo.list_machines(status=status_filter)


@app.post(
    "/api/machines",
    response_model=MachineTelemetryResponse,
    status_code=status.HTTP_201_CREATED,
    tags=["Machines"],
)
def create_or_update_machine(payload: MachineCreateRequest) -> dict[str, Any]:
    raw_doc = payload.model_dump(exclude_none=True)
    raw_doc["source"] = "api"
    return repo.upsert_machine(raw_doc)


@app.post("/api/upload", response_model=UploadDatasetResponse, tags=["Data Upload"])
async def upload_sensor_dataset(
    file: UploadFile = File(...),
    mode: Literal["preview", "merge", "replace"] = Form(default="preview"),
) -> dict[str, Any]:
    filename = (file.filename or "").strip()
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must include a valid filename.",
        )

    lower_name = filename.lower()
    if not lower_name.endswith((".csv", ".xlsx", ".xls")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file format. Only .csv, .xlsx, and .xls files are accepted.",
        )

    content = await file.read(settings.max_upload_bytes + 1)
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )
    if len(content) > settings.max_upload_bytes:
        max_mb = settings.max_upload_bytes // (1024 * 1024)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds the {max_mb} MB upload limit.",
        )

    try:
        parsed = parse_and_validate_upload_bytes(content, filename, ingest_mode=mode)
    except Exception as exc:
        logger.warning("Failed to parse uploaded file '%s': %s", filename, type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to parse spreadsheet/CSV contents. Verify file encoding and format.",
        ) from exc

    if parsed["isValid"] and mode in {"merge", "replace"}:
        repo.bulk_ingest_machines(parsed["previewRows"], mode=mode)
        parsed["persisted"] = True
        ts_prefix = f"UP-ML-{int(time.time())}"
        snapshot = derive_ml_predictions(
            parsed["previewRows"], evaluated_at=utc_now_label(), id_prefix=ts_prefix
        )[:5]
        repo.store_predictions(snapshot)

    return parsed


@app.post("/api/predict", response_model=PredictEndpointResponse, tags=["Predictions"])
def run_predictions(payload: PredictionRequest | None = None) -> dict[str, Any]:
    """Execute trained Random Forest + Isolation Forest models over fleet machines."""
    req = payload or PredictionRequest()
    if req.machineIds:
        machines = repo.get_machines_by_ids(req.machineIds)
        if not machines:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="None of the requested machine IDs exist in the database.",
            )
    else:
        machines = repo.list_machines()

    timestamp = utc_now_label()
    prefix = f"ML-{int(time.time() * 1000)}"
    predictions = derive_ml_predictions(
        machines, evaluated_at=timestamp, id_prefix=prefix
    )

    if req.persistHistory and predictions:
        repo.store_predictions(predictions)

    alerts = repo.sync_alerts_from_machines(repo.list_machines())

    return {
        "evaluatedCount": len(predictions),
        "assessmentMode": "ml_random_forest",
        "predictions": predictions,
        "alertsGenerated": len(alerts),
    }


@app.get("/api/predictions", response_model=list[PredictionRecordResponse], tags=["Predictions"])
def get_predictions(
    machine_id: str | None = Query(default=None, min_length=1, max_length=32),
    limit: int = Query(default=50, ge=1, le=200),
) -> list[dict[str, Any]]:
    return repo.list_predictions(machine_id=machine_id, limit=limit)


@app.get("/api/alerts", response_model=list[FleetAlertResponse], tags=["Alerts"])
def get_alerts(
    severity: Literal["attention", "critical"] | None = Query(default=None),
) -> list[dict[str, Any]]:
    return repo.list_alerts(severity=severity)


@app.patch(
    "/api/alerts/{alert_id}/acknowledge",
    response_model=FleetAlertResponse,
    tags=["Alerts"],
)
def acknowledge_alert(alert_id: str) -> dict[str, Any]:
    updated = repo.toggle_alert_acknowledged(alert_id)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Alert '{alert_id}' was not found.",
        )
    return updated


@app.get("/api/reports", response_model=ReportPayloadResponse, tags=["Reports"])
def get_report_payload(
    include_healthy: bool = Query(default=True),
) -> dict[str, Any]:
    all_machines = repo.list_machines()
    selected_machines = (
        all_machines
        if include_healthy
        else [m for m in all_machines if m["status"] != "healthy"]
    )
    summary = compute_fleet_summary(all_machines)
    predictions = derive_ml_predictions(all_machines)
    root_causes = derive_ml_enriched_root_causes(all_machines, predictions)
    recommendations = derive_ml_enriched_maintenance(all_machines, predictions)
    alerts = repo.list_alerts()
    meta = ml_service.get_metadata()

    return {
        "generatedAt": utc_now_label(),
        "summary": summary,
        "machines": selected_machines,
        "predictions": predictions,
        "rootCauses": root_causes,
        "recommendations": recommendations,
        "alerts": alerts,
        "mlMetrics": {
            "modelVersion": meta.get("modelVersion"),
            "trainedAt": meta.get("trainedAt"),
            "failureMetrics": meta.get("failureModel", {}).get("metrics"),
            "anomalyMetrics": meta.get("anomalyModel", {}).get("metrics"),
        },
        "diagnosticNote": (
            "Failure predictions and anomaly flags are generated by trained scikit-learn "
            "RandomForestClassifier and IsolationForest models trained on the UCI AI4I 2020 "
            "Predictive Maintenance Dataset. Root cause entries reflect probable contributing "
            "factors pending physical technician verification."
        ),
    }
