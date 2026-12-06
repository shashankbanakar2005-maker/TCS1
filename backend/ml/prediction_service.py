"""Trained ML Prediction, Anomaly Detection, Root Cause, and Maintenance Service."""

from __future__ import annotations

import json
import math
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from .train_models import (
    FEATURE_COLUMNS,
    ISO_FOREST_MODEL_PATH,
    METADATA_PATH,
    MODELS_DIR,
    RF_CATEGORY_MODEL_PATH,
    RF_FAILURE_MODEL_PATH,
    train_and_save_models,
)

FEATURE_UNITS: dict[str, str] = {
    "Air temperature [K]": "K",
    "Process temperature [K]": "K",
    "Rotational speed [rpm]": "rpm",
    "Torque [Nm]": "Nm",
    "Tool wear [min]": "min",
}


def _utc_now_label() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


class PredictiveMaintenanceMLService:
    """Thread-safe inference wrapper around persisted AI4I 2020 scikit-learn pipelines."""

    def __init__(self, models_dir: Path = MODELS_DIR) -> None:
        self._models_dir = models_dir
        self._lock = threading.Lock()
        self._loaded = False
        self._rf_failure: Any = None
        self._rf_category: Any = None
        self._iso_forest: Any = None
        self._metadata: dict[str, Any] = {}

    def ensure_loaded(self) -> None:
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            rf_path = self._models_dir / RF_FAILURE_MODEL_PATH.name
            cat_path = self._models_dir / RF_CATEGORY_MODEL_PATH.name
            iso_path = self._models_dir / ISO_FOREST_MODEL_PATH.name
            meta_path = self._models_dir / METADATA_PATH.name

            if not (rf_path.exists() and cat_path.exists() and iso_path.exists() and meta_path.exists()):
                train_and_save_models(models_dir=self._models_dir)

            self._rf_failure = joblib.load(rf_path)
            self._rf_category = joblib.load(cat_path)
            self._iso_forest = joblib.load(iso_path)
            # Single-threaded inference avoids multi-process/OpenMP pool overhead on small batches
            self._rf_failure.named_steps["classifier"].n_jobs = 1
            self._rf_category.named_steps["classifier"].n_jobs = 1
            self._iso_forest.named_steps["detector"].n_jobs = 1
            self._metadata = json.loads(meta_path.read_text(encoding="utf-8"))
            self._loaded = True

    def get_metadata(self) -> dict[str, Any]:
        self.ensure_loaded()
        return self._metadata

    def _importance_map(self) -> dict[str, float]:
        self.ensure_loaded()
        return {
            item["feature"]: float(item["importance"])
            for item in self._metadata["failureModel"]["featureImportances"]
        }

    def _analyze_abnormal_features(
        self,
        values: dict[str, float],
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Compare live sensor vector against training distribution and RF feature weights."""
        stats = self._metadata["trainingFeatureStats"]
        importances = self._importance_map()

        abnormal_features: list[dict[str, Any]] = []
        contributions: list[dict[str, Any]] = []

        for col in FEATURE_COLUMNS:
            val = float(values[col])
            col_stat = stats[col]
            mean = float(col_stat["mean"])
            std = max(1e-6, float(col_stat["std"]))
            p05 = float(col_stat["p05"])
            p95 = float(col_stat["p95"])
            z_score = (val - mean) / std
            imp = importances.get(col, 0.2)
            weighted_impact = round(abs(z_score) * imp * 100.0, 2)

            if val > p95 or z_score >= 1.8:
                direction = "above_normal"
                severity = "critical" if abs(z_score) >= 2.5 else "attention"
            elif val < p05 or z_score <= -1.8:
                direction = "below_normal"
                severity = "critical" if abs(z_score) >= 2.5 else "attention"
            else:
                direction = "nominal"
                severity = "normal"

            entry = {
                "feature": col,
                "value": round(val, 2),
                "unit": FEATURE_UNITS[col],
                "trainingRange": f"{p05:.1f}–{p95:.1f} {FEATURE_UNITS[col]}",
                "trainingMean": round(mean, 2),
                "zScore": round(z_score, 2),
                "direction": direction,
                "severity": severity,
                "modelImportancePercent": round(imp * 100.0, 1),
                "impactScore": weighted_impact,
            }
            contributions.append(entry)
            if severity != "normal":
                abnormal_features.append(entry)

        contributions.sort(key=lambda item: item["impactScore"], reverse=True)
        abnormal_features.sort(key=lambda item: abs(item["zScore"]), reverse=True)
        return abnormal_features, contributions

    def _build_root_cause_analysis(
        self,
        values: dict[str, float],
        failure_probability_pct: float,
        predicted_category: str,
        is_anomaly: bool,
        anomaly_score: float,
        abnormal_features: list[dict[str, Any]],
    ) -> dict[str, Any]:
        """Distinguish data-driven probable contributing factors from confirmed physical causes."""
        air_t = values["Air temperature [K]"]
        proc_t = values["Process temperature [K]"]
        rpm = values["Rotational speed [rpm]"]
        torque = values["Torque [Nm]"]
        wear = values["Tool wear [min]"]

        temp_delta = round(proc_t - air_t, 2)
        power_w = round(torque * rpm * (2.0 * math.pi / 60.0), 1)
        overstrain = round(wear * torque, 1)

        probable_factors: list[str] = []
        verification_steps: list[str] = []

        if "Heat Dissipation" in predicted_category or (temp_delta < 8.6 and rpm < 1380):
            probable_factors.append(
                f"Narrow process-to-air temperature differential ({temp_delta:.1f} K) paired with reduced rotational speed ({rpm:.0f} rpm) indicates probable heat dissipation inefficiency (AI4I HDF pattern)."
            )
            verification_steps.append(
                "Inspect cooling fins, coolant circulation flow, and ambient air intake temperature around the spindle housing."
            )

        if "Power Failure" in predicted_category or power_w < 3500 or power_w > 9000:
            power_qualifier = (
                "lies outside"
                if (power_w < 3500 or power_w > 9000)
                else "operates near the upper/lower limits of"
            )
            probable_factors.append(
                f"Computed shaft power ({power_w:,.0f} W from {torque:.1f} Nm at {rpm:.0f} rpm) {power_qualifier} the standard 3,500–9,000 W AI4I operating window, pointing to a probable drive power or load-regulation fault (AI4I PWF pattern)."
            )
            verification_steps.append(
                "Audit motor current draw, VFD torque-limit logs, and supply voltage stability under active cutting load."
            )

        if "Overstrain" in predicted_category or overstrain >= 11000:
            probable_factors.append(
                f"Combined tool wear and torque product ({overstrain:,.0f} min·Nm; wear {wear:.0f} min, torque {torque:.1f} Nm) suggests probable mechanical overstrain on tooling and drive bearings (AI4I OSF pattern)."
            )
            verification_steps.append(
                "Measure cutting feed resistance, inspect tool insert geometry for chipping, and check drive-end bearing play."
            )

        if "Tool Wear" in predicted_category or wear >= 200:
            probable_factors.append(
                f"Cumulative tool wear ({wear:.0f} min) is near or above the AI4I critical wear threshold (200–240 min), making progressive cutting-edge degradation a probable primary contributor (AI4I TWF pattern)."
            )
            verification_steps.append(
                "Inspect cutting tool flank wear microscopically and compare against OEM replacement limits."
            )

        if is_anomaly and not probable_factors:
            probable_factors.append(
                f"Isolation Forest flagged a multivariate sensor anomaly (decision score {anomaly_score:.3f}), indicating an unusual joint operating state across temperature, speed, torque, and wear."
            )
            verification_steps.append(
                "Cross-check all five sensor transducers for calibration drift and review recent process recipe changes."
            )

        if not probable_factors:
            if abnormal_features:
                top_f = abnormal_features[0]
                probable_factors.append(
                    f"{top_f['feature']} ({top_f['value']} {top_f['unit']}, z={top_f['zScore']:+.2f}) shows early drift outside the training 5th–95th percentile envelope ({top_f['trainingRange']})."
                )
                verification_steps.append(
                    f"Trend {top_f['feature']} over the next shift and verify sensor zero-point calibration."
                )
            else:
                probable_factors.append(
                    "All five AI4I sensor channels lie within the nominal training distribution with no high-risk failure signature detected."
                )
                verification_steps.append(
                    "Continue scheduled preventive condition monitoring at the next routine inspection interval."
                )

        if not verification_steps:
            verification_steps.append(
                "Perform physical technician inspection and log confirmed findings in CMMS before closing work order."
            )

        return {
            "probableCauses": probable_factors,
            "confirmedCauses": [],
            "confirmationStatus": "probable_only_pending_inspection",
            "confirmationNote": (
                "Probable contributing factors are inferred from trained Random Forest feature weights and "
                "Isolation Forest anomaly scores. Confirmed root causes require physical technician inspection "
                "and measurement verification."
            ),
            "derivedPhysics": {
                "temperatureDeltaK": temp_delta,
                "mechanicalPowerW": power_w,
                "overstrainIndexMinNm": overstrain,
            },
            "verificationSteps": verification_steps,
            "failureProbabilityPercent": failure_probability_pct,
        }

    def _build_maintenance_recommendations(
        self,
        risk_level: str,
        predicted_category: str,
        is_anomaly: bool,
        values: dict[str, float],
        machine_id: str,
        machine_name: str,
    ) -> list[dict[str, Any]]:
        """Generate structured maintenance recommendations from ML failure categories & anomalies."""
        recs: list[dict[str, Any]] = []
        wear = values["Tool wear [min]"]
        torque = values["Torque [Nm]"]
        temp_delta = values["Process temperature [K]"] - values["Air temperature [K]"]

        if risk_level == "High":
            priority = "immediate"
            window = "Within 4–12 hours (planned immediate stop)"
            downtime = 3.5
        elif risk_level == "Medium" or is_anomaly:
            priority = "scheduled"
            window = "Within 24–72 hours (next shift changeover)"
            downtime = 2.0
        else:
            priority = "preventive"
            window = "Next scheduled PM window"
            downtime = 1.0

        if "Heat Dissipation" in predicted_category or temp_delta < 8.6:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-HDF",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "Heat Dissipation Failure (HDF)",
                    "title": "Service cooling circuit & verify spindle heat dissipation",
                    "actionSummary": (
                        f"Flush heat exchanger lines, clear coolant/air filters, and verify ambient vs process "
                        f"thermal delta (currently {temp_delta:.1f} K) on {machine_name}."
                    ),
                    "priority": priority,
                    "status": "pending",
                    "estimatedDowntimeHours": downtime,
                    "suggestedWindow": window,
                    "preventiveTip": "Monitor process-to-air temperature delta continuously; alert if delta drops below 9.0 K.",
                    "relatedParameter": "Air/Process Temperature & RPM",
                }
            )

        if "Tool Wear" in predicted_category or wear >= 195:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-TWF",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "Tool Wear Failure (TWF)",
                    "title": "Replace cutting tool assembly & recalibrate tool offset",
                    "actionSummary": (
                        f"Tool wear reached {wear:.0f} min on {machine_name}. Swap worn inserts/tooling "
                        "and reset tool-life counters before catastrophic edge fracture."
                    ),
                    "priority": "immediate" if wear >= 210 or risk_level == "High" else priority,
                    "status": "pending",
                    "estimatedDowntimeHours": 1.5,
                    "suggestedWindow": "Before next production batch" if wear >= 210 else window,
                    "preventiveTip": "Enforce automatic tool-change alerts at 185 minutes of cumulative cutting time.",
                    "relatedParameter": "Tool Wear (min)",
                }
            )

        if "Overstrain" in predicted_category or (wear * torque) >= 10500:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-OSF",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "Overstrain Failure (OSF)",
                    "title": "Reduce cutting load & inspect drive-train mechanical strain",
                    "actionSummary": (
                        f"High combined torque ({torque:.1f} Nm) and tool wear ({wear:.0f} min) on {machine_name}. "
                        "Audit feed rates, replace worn tooling, and inspect shaft couplings and bearings."
                    ),
                    "priority": priority,
                    "status": "pending",
                    "estimatedDowntimeHours": downtime,
                    "suggestedWindow": window,
                    "preventiveTip": "Set torque-limiting interlocks when cumulative tool wear exceeds 170 minutes.",
                    "relatedParameter": "Torque & Tool Wear",
                }
            )

        if "Power Failure" in predicted_category:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-PWF",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "Power Failure (PWF)",
                    "title": "Inspect VFD drive inverter, power supply & torque regulator",
                    "actionSummary": (
                        f"Mechanical shaft power on {machine_name} deviates from safe AI4I operating bounds. "
                        "Check drive inverter fault logs, motor windings, and mechanical transmission resistance."
                    ),
                    "priority": priority,
                    "status": "pending",
                    "estimatedDowntimeHours": 3.0,
                    "suggestedWindow": window,
                    "preventiveTip": "Log real-time kW demand against spindle RPM to catch power excursions early.",
                    "relatedParameter": "Torque & Rotational Speed",
                }
            )

        if is_anomaly and not recs:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-ANOM",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "Sensor Anomaly (Isolation Forest)",
                    "title": "Perform targeted sensor calibration & mechanical walkdown",
                    "actionSummary": (
                        f"Isolation Forest detected an unusual multivariate sensor state on {machine_name}. "
                        "Verify sensor calibration, lubrication levels, and load stability."
                    ),
                    "priority": "scheduled",
                    "status": "pending",
                    "estimatedDowntimeHours": 1.5,
                    "suggestedWindow": "Within 24–48 hours",
                    "preventiveTip": "Investigate multivariate anomalies promptly even when single-channel alarms remain clear.",
                    "relatedParameter": "Multivariate Sensors",
                }
            )

        if not recs:
            recs.append(
                {
                    "id": f"ML-MNT-{machine_id}-PM",
                    "machineId": machine_id,
                    "machineName": machine_name,
                    "failureCategory": "No Failure Predicted",
                    "title": "Maintain standard preventive maintenance cadence",
                    "actionSummary": (
                        f"Random Forest and Isolation Forest models report nominal operation on {machine_name}. "
                        "Proceed with routine lubrication, filter inspection, and tool-wear tracking."
                    ),
                    "priority": "preventive",
                    "status": "pending",
                    "estimatedDowntimeHours": 1.0,
                    "suggestedWindow": "Next monthly PM window",
                    "preventiveTip": "Keep continuous telemetry logging active to support periodic model retraining.",
                    "relatedParameter": "All AI4I Sensor Channels",
                }
            )

        return recs

    def predict_from_ai4i_sensors(
        self,
        air_temperature_k: float,
        process_temperature_k: float,
        rotational_speed_rpm: float,
        torque_nm: float,
        tool_wear_min: float,
        machine_id: str = "SENSOR-LIVE",
        machine_name: str = "Live Sensor Input",
        feature_source: str = "native_ai4i_sensors",
    ) -> dict[str, Any]:
        """Run actual trained Random Forest + Isolation Forest inference on 5 AI4I sensor values."""
        self.ensure_loaded()

        values = {
            "Air temperature [K]": float(air_temperature_k),
            "Process temperature [K]": float(process_temperature_k),
            "Rotational speed [rpm]": float(rotational_speed_rpm),
            "Torque [Nm]": float(torque_nm),
            "Tool wear [min]": float(tool_wear_min),
        }
        input_df = pd.DataFrame([values], columns=FEATURE_COLUMNS)

        # 1. Trained Random Forest binary failure prediction
        pred_label = int(self._rf_failure.predict(input_df)[0])
        proba_arr = self._rf_failure.predict_proba(input_df)[0]
        failure_prob = float(proba_arr[1])
        failure_prob_pct = round(failure_prob * 100.0, 1)

        if failure_prob >= 0.60:
            risk_label = "High"
        elif failure_prob >= 0.25:
            risk_label = "Medium"
        else:
            risk_label = "Low"

        if failure_prob >= 0.75:
            risk_tier = "critical"
        elif failure_prob >= 0.50:
            risk_tier = "high"
        elif failure_prob >= 0.25:
            risk_tier = "moderate"
        else:
            risk_tier = "low"

        # 2. Trained Random Forest failure category prediction
        cat_classes = list(self._rf_category.classes_)
        cat_probas = self._rf_category.predict_proba(input_df)[0]
        cat_ranked = sorted(
            zip(cat_classes, [float(p) for p in cat_probas]),
            key=lambda pair: pair[1],
            reverse=True,
        )
        predicted_category = str(self._rf_category.predict(input_df)[0])
        # If binary classifier predicts failure or medium/high risk, surface top specific failure mode
        if (pred_label == 1 or failure_prob >= 0.25) and predicted_category == "No Failure":
            non_normal = [pair for pair in cat_ranked if pair[0] != "No Failure"]
            if non_normal and non_normal[0][1] > 0.05:
                predicted_category = non_normal[0][0]
            else:
                predicted_category = "Elevated Failure Risk (Mixed Factors)"

        # 3. Trained Isolation Forest anomaly detection
        iso_pred = int(self._iso_forest.predict(input_df)[0])
        iso_score = round(float(self._iso_forest.decision_function(input_df)[0]), 4)
        is_anomaly = iso_pred == -1

        # 4. Feature-level anomaly & root-cause analysis (probable vs confirmed)
        abnormal_features, feature_contributions = self._analyze_abnormal_features(values)
        root_cause = self._build_root_cause_analysis(
            values=values,
            failure_probability_pct=failure_prob_pct,
            predicted_category=predicted_category,
            is_anomaly=is_anomaly,
            anomaly_score=iso_score,
            abnormal_features=abnormal_features,
        )

        # 5. Targeted maintenance recommendations
        recommendations = self._build_maintenance_recommendations(
            risk_level=risk_label,
            predicted_category=predicted_category,
            is_anomaly=is_anomaly,
            values=values,
            machine_id=machine_id,
            machine_name=machine_name,
        )

        horizon_hours: int | None
        if failure_prob >= 0.75:
            horizon_hours = 12
        elif failure_prob >= 0.50:
            horizon_hours = 36
        elif failure_prob >= 0.25:
            horizon_hours = 96
        else:
            horizon_hours = None

        return {
            "machineId": machine_id,
            "machineName": machine_name,
            "evaluatedAt": _utc_now_label(),
            "modelVersion": self._metadata.get("modelVersion", "ai4i-rf-iso-v1.0"),
            "featureSource": feature_source,
            "machineFailure": "Yes" if pred_label == 1 else "No",
            "machineFailureFlag": pred_label == 1,
            "failureProbability": failure_prob_pct,
            "riskLevel": risk_label,
            "riskTier": risk_tier,
            "predictedFailureCategory": predicted_category,
            "estimatedHorizonHours": horizon_hours,
            "anomalyDetection": {
                "isAnomaly": is_anomaly,
                "status": "Anomalous" if is_anomaly else "Normal",
                "anomalyScore": iso_score,
                "abnormalFeatureCount": len(abnormal_features),
            },
            "sensorInputs": {
                "airTemperatureK": round(float(air_temperature_k), 2),
                "processTemperatureK": round(float(process_temperature_k), 2),
                "rotationalSpeedRpm": round(float(rotational_speed_rpm), 1),
                "torqueNm": round(float(torque_nm), 2),
                "toolWearMin": round(float(tool_wear_min), 1),
            },
            "abnormalFeatures": abnormal_features,
            "featureContributions": feature_contributions,
            "rootCauseAnalysis": root_cause,
            "maintenanceRecommendations": recommendations,
        }

    def extract_ai4i_features_from_machine(self, machine: dict[str, Any]) -> tuple[dict[str, float], str]:
        """Use native AI4I fields when present on machine doc, else map plant telemetry physically."""
        has_native = all(
            machine.get(k) is not None
            for k in ("airTemperatureK", "processTemperatureK", "torqueNm", "toolWearMin")
        )
        if has_native:
            return (
                {
                    "air_temperature_k": float(machine["airTemperatureK"]),
                    "process_temperature_k": float(machine["processTemperatureK"]),
                    "rotational_speed_rpm": float(machine["rotationalSpeed"]),
                    "torque_nm": float(machine["torqueNm"]),
                    "tool_wear_min": float(machine["toolWearMin"]),
                },
                "native_ai4i_sensors",
            )

        # Deterministic physical conversion for uploaded plant telemetry CSVs without AI4I columns
        temp_c = float(machine.get("temperature", 65.0))
        vib = float(machine.get("vibration", 2.5))
        pressure = float(machine.get("pressure", 6.8))
        rpm = float(machine.get("rotationalSpeed", 1500.0))
        hours = float(machine.get("operatingHours", 3200.0))

        # Scale shop-floor readings into the AI4I 2020 sensor domain consistently
        air_k = float(np.clip(296.5 + (temp_c - 50.0) * 0.14, 295.3, 304.5))
        # High temp narrows thermal headroom (HDF risk)
        thermal_delta = float(np.clip(11.0 - max(0.0, temp_c - 75.0) * 0.16, 7.6, 12.1))
        proc_k = float(np.clip(air_k + thermal_delta, 305.7, 313.8))
        ai4i_rpm = float(np.clip(rpm if 1168 <= rpm <= 2886 else 1500.0 + (rpm - 1800.0) * 0.15, 1180.0, 2850.0))
        torque_nm = float(np.clip(26.0 + vib * 4.6 + max(0.0, pressure - 7.5) * 3.0, 12.0, 76.0))
        tool_wear = float(np.clip(hours * 0.024 + max(0.0, vib - 3.0) * 16.0, 5.0, 245.0))

        return (
            {
                "air_temperature_k": round(air_k, 1),
                "process_temperature_k": round(proc_k, 1),
                "rotational_speed_rpm": round(ai4i_rpm, 1),
                "torque_nm": round(torque_nm, 1),
                "tool_wear_min": round(tool_wear, 1),
            },
            "mapped_from_plant_telemetry",
        )

    def predict_for_machine(
        self,
        machine: dict[str, Any],
        evaluated_at: str | None = None,
        id_prefix: str = "ML",
    ) -> dict[str, Any]:
        """Score a fleet machine document using the trained RF + Isolation Forest models."""
        features, source = self.extract_ai4i_features_from_machine(machine)
        inference = self.predict_from_ai4i_sensors(
            air_temperature_k=features["air_temperature_k"],
            process_temperature_k=features["process_temperature_k"],
            rotational_speed_rpm=features["rotational_speed_rpm"],
            torque_nm=features["torque_nm"],
            tool_wear_min=features["tool_wear_min"],
            machine_id=str(machine["id"]),
            machine_name=str(machine["name"]),
            feature_source=source,
        )

        ts = evaluated_at or inference["evaluatedAt"]
        triggering = [
            f"{f['feature']} ({f['value']} {f['unit']})"
            for f in inference["abnormalFeatures"][:3]
        ]
        if not triggering:
            top = inference["featureContributions"][0]
            triggering = [f"All AI4I channels nominal (top factor: {top['feature']})"]

        return {
            "id": f"{id_prefix}-{machine['id']}",
            "machineId": str(machine["id"]),
            "machineName": str(machine["name"]),
            "evaluatedAt": ts,
            "assessmentMode": "ml_random_forest",
            "machineFailure": inference["machineFailure"],
            "predictedCondition": (
                inference["predictedFailureCategory"]
                if inference["predictedFailureCategory"] != "No Failure"
                else "Operating within nominal ML envelope"
            ),
            "baselineRiskPercent": int(round(inference["failureProbability"])),
            "failureProbability": inference["failureProbability"],
            "riskLevel": inference["riskTier"],
            "mlRiskLabel": inference["riskLevel"],
            "anomalyDetected": inference["anomalyDetection"]["isAnomaly"],
            "anomalyScore": inference["anomalyDetection"]["anomalyScore"],
            "estimatedHorizonHours": inference["estimatedHorizonHours"],
            "triggeringMetrics": triggering,
            "sensorInputs": inference["sensorInputs"],
            "abnormalFeatures": inference["abnormalFeatures"],
            "probableCauses": inference["rootCauseAnalysis"]["probableCauses"],
            "confirmedCauses": inference["rootCauseAnalysis"]["confirmedCauses"],
            "confirmationNote": inference["rootCauseAnalysis"]["confirmationNote"],
            "verificationSteps": inference["rootCauseAnalysis"]["verificationSteps"],
            "recommendedActions": inference["maintenanceRecommendations"],
            "modelNote": (
                f"Generated by trained scikit-learn RandomForestClassifier & IsolationForest "
                f"({inference['modelVersion']}, AI4I 2020 dataset; source: {source})."
            ),
        }


ml_service = PredictiveMaintenanceMLService()
