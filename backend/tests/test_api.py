"""End-to-end API tests covering every FastAPI endpoint, CSV/Excel upload, validation, and MongoDB persistence."""

from __future__ import annotations

import io
import os

import pandas as pd
import pytest
from fastapi.testclient import TestClient

os.environ["ALLOW_INMEMORY_MONGO_FALLBACK"] = "true"
os.environ["MONGODB_URI"] = "mongodb://127.0.0.1:27999"  # unreachable port triggers dev mongomock cleanly

from app.main import app


@pytest.fixture(scope="module")
def client() -> TestClient:
    with TestClient(app) as test_client:
        yield test_client


def test_health_and_dashboard_endpoints(client: TestClient) -> None:
    health_res = client.get("/api/health")
    assert health_res.status_code == 200
    assert health_res.json()["status"] == "ok"

    dash_res = client.get("/api/dashboard")
    assert dash_res.status_code == 200
    body = dash_res.json()
    assert body["summary"]["total"] == 12
    assert len(body["machines"]) == 12
    assert len(body["alerts"]) >= 5
    assert len(body["sensorTrend24h"]) == 12


def test_get_and_post_machines_with_validation(client: TestClient) -> None:
    list_res = client.get("/api/machines")
    assert list_res.status_code == 200
    assert len(list_res.json()) == 12

    crit_res = client.get("/api/machines", params={"status": "critical"})
    assert crit_res.status_code == 200
    assert all(m["status"] == "critical" for m in crit_res.json())

    # Invalid payload should return structured 422
    bad_res = client.post(
        "/api/machines",
        json={
            "id": "BAD ID WITH SPACES!",
            "name": "Invalid Pump",
            "temperature": 999.0,
            "vibration": -5.0,
            "pressure": 7.0,
            "rotationalSpeed": 1800,
        },
    )
    assert bad_res.status_code == 422
    assert bad_res.json()["error"] == "Validation Error"

    # Valid POST /api/machines persists and triggers alerts for abnormal telemetry
    create_res = client.post(
        "/api/machines",
        json={
            "id": "PMP-950",
            "name": "Secondary Slurry Pump",
            "type": "Centrifugal Pump",
            "location": "Bay E · Line 2",
            "temperature": 93.4,
            "vibration": 7.9,
            "pressure": 6.2,
            "rotationalSpeed": 1790,
            "operatingHours": 4100,
        },
    )
    assert create_res.status_code == 201
    created = create_res.json()
    assert created["id"] == "PMP-950"
    assert created["status"] == "critical"

    # Confirm persisted in GET /api/machines
    after_res = client.get("/api/machines")
    assert any(m["id"] == "PMP-950" for m in after_res.json())


def test_upload_csv_and_excel_validation_and_persistence(client: TestClient) -> None:
    # 1. Unsupported extension
    bad_ext = client.post(
        "/api/upload",
        files={"file": ("notes.txt", b"hello world", "text/plain")},
        data={"mode": "preview"},
    )
    assert bad_ext.status_code == 400

    # 2. CSV with missing required columns
    missing_col_csv = b"machine_id,temperature\nCNC-99,70.5\n"
    missing_res = client.post(
        "/api/upload",
        files={"file": ("missing.csv", missing_col_csv, "text/csv")},
        data={"mode": "preview"},
    )
    assert missing_res.status_code == 200
    missing_body = missing_res.json()
    assert missing_body["isValid"] is False
    assert "vibration" in missing_body["missingRequiredColumns"]

    # 3. Valid CSV upload with merge persistence
    valid_csv = (
        "machine_id,machine_name,machine_type,location,temperature,vibration,pressure,rotational_speed\n"
        "CNC-880,Gantry Mill 8,CNC Machining Center,Bay F,84.2,5.3,6.7,1810\n"
        "BLW-881,Cleanroom Fan 2,Blower,Bay F,52.0,1.7,6.0,1495\n"
    ).encode("utf-8")
    csv_res = client.post(
        "/api/upload",
        files={"file": ("shift_data.csv", valid_csv, "text/csv")},
        data={"mode": "merge"},
    )
    assert csv_res.status_code == 200
    csv_body = csv_res.json()
    assert csv_body["isValid"] is True
    assert csv_body["persisted"] is True
    assert csv_body["validRows"] == 2

    # 4. Valid Excel (.xlsx) upload preview
    excel_buf = io.BytesIO()
    df = pd.DataFrame(
        [
            {
                "Machine ID": "TRB-882",
                "Machine Name": "Auxiliary Turbine 8",
                "Temperature (°C)": 61.5,
                "Vibration (mm/s)": 2.1,
                "Pressure (bar)": 7.2,
                "RPM": 3000,
            }
        ]
    )
    df.to_excel(excel_buf, index=False, engine="openpyxl")
    excel_buf.seek(0)

    xlsx_res = client.post(
        "/api/upload",
        files={
            "file": (
                "turbine_log.xlsx",
                excel_buf.getvalue(),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
        },
        data={"mode": "preview"},
    )
    assert xlsx_res.status_code == 200
    xlsx_body = xlsx_res.json()
    assert xlsx_body["isValid"] is True
    assert xlsx_body["validRows"] == 1
    assert xlsx_body["previewRows"][0]["id"] == "TRB-882"


def test_predict_predictions_alerts_and_reports_endpoints(client: TestClient) -> None:
    # POST /api/predict persists real Random Forest + Isolation Forest evaluation records
    pred_res = client.post(
        "/api/predict",
        json={"machineIds": ["CNC-104", "PMP-950"], "persistHistory": True},
    )
    assert pred_res.status_code == 200
    pred_body = pred_res.json()
    assert pred_body["evaluatedCount"] == 2
    assert pred_body["assessmentMode"] == "ml_random_forest"
    assert all(p["machineFailure"] in {"Yes", "No"} for p in pred_body["predictions"])
    assert all(p["mlRiskLabel"] in {"Low", "Medium", "High"} for p in pred_body["predictions"])

    # GET /api/predictions returns stored history
    hist_res = client.get("/api/predictions", params={"machine_id": "PMP-950"})
    assert hist_res.status_code == 200
    assert len(hist_res.json()) >= 1
    assert hist_res.json()[0]["machineId"] == "PMP-950"

    # GET /api/alerts & PATCH acknowledge
    alerts_res = client.get("/api/alerts")
    assert alerts_res.status_code == 200
    alerts = alerts_res.json()
    assert len(alerts) >= 1
    first_alert_id = alerts[0]["id"]

    ack_res = client.patch(f"/api/alerts/{first_alert_id}/acknowledge")
    assert ack_res.status_code == 200
    assert ack_res.json()["acknowledged"] is True

    # GET /api/reports
    rep_res = client.get("/api/reports", params={"include_healthy": "false"})
    assert rep_res.status_code == 200
    rep_body = rep_res.json()
    assert all(m["status"] != "healthy" for m in rep_body["machines"])
    assert len(rep_body["rootCauses"]) >= 1
    assert len(rep_body["recommendations"]) >= 1
    assert rep_body["mlMetrics"] is not None


def test_ml_metrics_and_live_sensor_prediction(client: TestClient) -> None:
    metrics_res = client.get("/api/ml/metrics")
    assert metrics_res.status_code == 200
    metrics = metrics_res.json()
    rf_m = metrics["failureModel"]["metrics"]
    assert 0.85 <= rf_m["accuracy"] <= 1.0
    assert 0.0 <= rf_m["precision"] <= 1.0
    assert 0.0 <= rf_m["recall"] <= 1.0
    assert 0.0 <= rf_m["f1Score"] <= 1.0
    assert len(rf_m["confusionMatrix"]["matrix"]) == 2
    assert len(metrics["failureModel"]["featureImportances"]) == 5

    # Nominal sensor vector -> Low risk, No failure
    low_res = client.post(
        "/api/ml/predict-sensor",
        json={
            "airTemperatureK": 298.5,
            "processTemperatureK": 309.1,
            "rotationalSpeedRpm": 1540,
            "torqueNm": 36.0,
            "toolWearMin": 45.0,
            "machineId": "TEST-NOMINAL",
            "machineName": "Nominal Test Unit",
        },
    )
    assert low_res.status_code == 200
    low_body = low_res.json()
    assert low_body["machineFailure"] == "No"
    assert low_body["riskLevel"] == "Low"
    assert low_body["failureProbability"] < 25.0
    assert low_body["rootCauseAnalysis"]["confirmedCauses"] == []

    # High overstrain + tool wear sensor vector -> Failure Yes, High risk, Anomaly detected
    high_res = client.post(
        "/api/ml/predict-sensor",
        json={
            "airTemperatureK": 302.8,
            "processTemperatureK": 310.9,
            "rotationalSpeedRpm": 1245,
            "torqueNm": 68.5,
            "toolWearMin": 232.0,
            "machineId": "TEST-FAULT",
            "machineName": "High Stress Test Spindle",
            "persistHistory": True,
        },
    )
    assert high_res.status_code == 200
    high_body = high_res.json()
    assert high_body["machineFailure"] == "Yes"
    assert high_body["riskLevel"] == "High"
    assert high_body["failureProbability"] >= 60.0
    assert high_body["anomalyDetection"]["isAnomaly"] is True
    assert len(high_body["rootCauseAnalysis"]["probableCauses"]) >= 1
    assert high_body["rootCauseAnalysis"]["confirmedCauses"] == []
    assert len(high_body["maintenanceRecommendations"]) >= 1

