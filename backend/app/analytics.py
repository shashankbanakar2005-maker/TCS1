"""Pandas & NumPy sensor telemetry processing, validation, and deterministic diagnostics."""

from __future__ import annotations

import io
import re
from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd

DEFAULT_THRESHOLDS: dict[str, float] = {
    "temperatureWarn": 78.0,
    "temperatureCrit": 90.0,
    "vibrationWarn": 4.5,
    "vibrationCrit": 7.1,
    "pressureMin": 4.5,
    "pressureMax": 9.5,
    "rpmNominal": 1800.0,
    "rpmTolerancePct": 12.0,
}

REQUIRED_COLUMNS = (
    "machine_id",
    "temperature",
    "vibration",
    "pressure",
    "rotational_speed",
)


def utc_now_label() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def utc_short_time() -> str:
    return datetime.now(timezone.utc).strftime("%H:%M UTC")


def normalize_header_key(raw_header: str) -> str:
    cleaned = re.sub(r"\(.*?\)", "", str(raw_header).strip().lower())
    cleaned = re.sub(r"[^a-z0-9]+", "_", cleaned).strip("_")

    if cleaned in {"machineid", "machine", "asset_id", "id", "machine_id"}:
        return "machine_id"
    if cleaned in {"name", "machine_name", "asset_name"}:
        return "machine_name"
    if cleaned in {"type", "machine_type", "category", "equipment_type"}:
        return "machine_type"
    if cleaned in {"location", "zone", "bay", "plant_area"}:
        return "location"
    if cleaned in {"temp", "temperature", "temperature_c", "temp_c"}:
        return "temperature"
    if cleaned in {"vib", "vibration", "vibration_mm_s", "vibration_rms"}:
        return "vibration"
    if cleaned in {"press", "pressure", "pressure_bar"}:
        return "pressure"
    if cleaned in {"rpm", "speed", "rotational_speed", "rotational_speed_rpm"}:
        return "rotational_speed"
    if cleaned in {"air_temperature", "air_temperature_k", "air_temp", "air_temp_k"}:
        return "air_temperature_k"
    if cleaned in {"process_temperature", "process_temperature_k", "process_temp", "process_temp_k"}:
        return "process_temperature_k"
    if cleaned in {"torque", "torque_nm"}:
        return "torque_nm"
    if cleaned in {"tool_wear", "tool_wear_min"}:
        return "tool_wear_min"
    return cleaned


def evaluate_machine_sensors(
    temperature: float,
    vibration: float,
    pressure: float,
    rotational_speed: int | float,
    thresholds: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Evaluate a machine's readings against ISO 10816 / OEM sensor thresholds."""
    t = {**DEFAULT_THRESHOLDS, **(thresholds or {})}
    abnormal_sensors: list[dict[str, Any]] = []
    penalty = 0

    # 1. Temperature
    if temperature >= t["temperatureCrit"]:
        dev = int(round(((temperature - t["temperatureWarn"]) / max(1.0, t["temperatureWarn"])) * 100))
        abnormal_sensors.append(
            {
                "parameter": "Temperature",
                "currentValue": round(float(temperature), 1),
                "unit": "°C",
                "nominalRange": f"< {t['temperatureWarn']:g} °C",
                "deviationPercent": max(1, dev),
                "severity": "critical",
            }
        )
        penalty += 38
    elif temperature >= t["temperatureWarn"]:
        dev = int(round(((temperature - t["temperatureWarn"]) / max(1.0, t["temperatureWarn"])) * 100))
        abnormal_sensors.append(
            {
                "parameter": "Temperature",
                "currentValue": round(float(temperature), 1),
                "unit": "°C",
                "nominalRange": f"< {t['temperatureWarn']:g} °C",
                "deviationPercent": max(1, dev),
                "severity": "attention",
            }
        )
        penalty += 18

    # 2. Vibration
    if vibration >= t["vibrationCrit"]:
        dev = int(round(((vibration - t["vibrationWarn"]) / max(0.1, t["vibrationWarn"])) * 100))
        abnormal_sensors.append(
            {
                "parameter": "Vibration",
                "currentValue": round(float(vibration), 2),
                "unit": "mm/s",
                "nominalRange": f"< {t['vibrationWarn']:g} mm/s",
                "deviationPercent": max(1, dev),
                "severity": "critical",
            }
        )
        penalty += 40
    elif vibration >= t["vibrationWarn"]:
        dev = int(round(((vibration - t["vibrationWarn"]) / max(0.1, t["vibrationWarn"])) * 100))
        abnormal_sensors.append(
            {
                "parameter": "Vibration",
                "currentValue": round(float(vibration), 2),
                "unit": "mm/s",
                "nominalRange": f"< {t['vibrationWarn']:g} mm/s",
                "deviationPercent": max(1, dev),
                "severity": "attention",
            }
        )
        penalty += 19

    # 3. Pressure
    if pressure < t["pressureMin"] or pressure > t["pressureMax"]:
        is_low = pressure < t["pressureMin"]
        bound = t["pressureMin"] if is_low else t["pressureMax"]
        dev_pct = int(round((abs(pressure - bound) / max(0.1, bound)) * 100))
        sev = "critical" if dev_pct >= 20 else "attention"
        abnormal_sensors.append(
            {
                "parameter": "Pressure",
                "currentValue": round(float(pressure), 2),
                "unit": "bar",
                "nominalRange": f"{t['pressureMin']:g}–{t['pressureMax']:g} bar",
                "deviationPercent": max(1, dev_pct),
                "severity": sev,
            }
        )
        penalty += 30 if sev == "critical" else 15

    # 4. Rotational Speed
    rpm_nominal = max(1.0, float(t["rpmNominal"]))
    rpm_drift_pct = int(round((abs(float(rotational_speed) - rpm_nominal) / rpm_nominal) * 100))
    if rpm_drift_pct > t["rpmTolerancePct"]:
        sev = "critical" if rpm_drift_pct >= t["rpmTolerancePct"] * 1.8 else "attention"
        min_rpm = int(round(rpm_nominal * (1.0 - t["rpmTolerancePct"] / 100.0)))
        max_rpm = int(round(rpm_nominal * (1.0 + t["rpmTolerancePct"] / 100.0)))
        abnormal_sensors.append(
            {
                "parameter": "Rotational Speed",
                "currentValue": int(round(float(rotational_speed))),
                "unit": "RPM",
                "nominalRange": f"{min_rpm}–{max_rpm} RPM",
                "deviationPercent": rpm_drift_pct,
                "severity": sev,
            }
        )
        penalty += 24 if sev == "critical" else 12

    has_critical = any(s["severity"] == "critical" for s in abnormal_sensors)
    has_attention = any(s["severity"] == "attention" for s in abnormal_sensors)

    if has_critical or penalty >= 45:
        status = "critical"
    elif has_attention or penalty >= 15:
        status = "attention"
    else:
        status = "healthy"

    if not abnormal_sensors:
        temp_ratio = float(temperature) / max(1.0, t["temperatureWarn"])
        vib_ratio = float(vibration) / max(0.1, t["vibrationWarn"])
        proximity = int(round(max(0.0, temp_ratio - 0.65) * 18.0 + max(0.0, vib_ratio - 0.5) * 16.0))
        penalty += min(12, proximity)

    health_index = int(np.clip(100 - penalty, 8, 100))
    return {
        "status": status,
        "healthIndex": health_index,
        "abnormalSensors": abnormal_sensors,
    }


def enrich_machine_document(raw: dict[str, Any]) -> dict[str, Any]:
    thresholds = {**DEFAULT_THRESHOLDS, **(raw.get("thresholds") or {})}
    evaluation = evaluate_machine_sensors(
        temperature=float(raw["temperature"]),
        vibration=float(raw["vibration"]),
        pressure=float(raw["pressure"]),
        rotational_speed=int(round(float(raw["rotationalSpeed"]))),
        thresholds=thresholds,
    )
    doc: dict[str, Any] = {
        "id": str(raw["id"]).strip(),
        "name": str(raw.get("name") or f"{raw['id']} Unit").strip(),
        "type": str(raw.get("type") or "Industrial Asset").strip(),
        "location": str(raw.get("location") or "Plant Floor").strip(),
        "temperature": round(float(raw["temperature"]), 1),
        "vibration": round(float(raw["vibration"]), 2),
        "pressure": round(float(raw["pressure"]), 2),
        "rotationalSpeed": int(round(float(raw["rotationalSpeed"]))),
        "operatingHours": int(raw.get("operatingHours", 3200)),
        "lastMaintenanceDate": str(raw.get("lastMaintenanceDate") or "2026-10-15"),
        "lastUpdated": str(raw.get("lastUpdated") or utc_short_time()),
        "status": evaluation["status"],
        "healthIndex": evaluation["healthIndex"],
        "thresholds": thresholds,
        "source": raw.get("source", "api"),
    }
    if raw.get("airTemperatureK") is not None:
        doc["airTemperatureK"] = round(float(raw["airTemperatureK"]), 2)
    if raw.get("processTemperatureK") is not None:
        doc["processTemperatureK"] = round(float(raw["processTemperatureK"]), 2)
    if raw.get("torqueNm") is not None:
        doc["torqueNm"] = round(float(raw["torqueNm"]), 2)
    if raw.get("toolWearMin") is not None:
        doc["toolWearMin"] = round(float(raw["toolWearMin"]), 1)
    return doc


def compute_fleet_summary(machines: list[dict[str, Any]]) -> dict[str, int]:
    """Compute fleet KPI counts and mean health index via NumPy."""
    if not machines:
        return {
            "total": 0,
            "healthy": 0,
            "attention": 0,
            "critical": 0,
            "averageHealthIndex": 0,
        }
    statuses = [m["status"] for m in machines]
    health_arr = np.array([m["healthIndex"] for m in machines], dtype=np.float64)
    return {
        "total": len(machines),
        "healthy": sum(1 for s in statuses if s == "healthy"),
        "attention": sum(1 for s in statuses if s == "attention"),
        "critical": sum(1 for s in statuses if s == "critical"),
        "averageHealthIndex": int(round(float(np.mean(health_arr)))),
    }


def build_fleet_trend_24h(machines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Generate a deterministic 24-hour fleet sensor trend anchored to current NumPy fleet means."""
    labels = [
        "00:00", "02:00", "04:00", "06:00", "08:00", "10:00",
        "12:00", "14:00", "16:00", "18:00", "20:00", "22:00",
    ]
    wave = np.array([-0.08, -0.07, -0.05, -0.04, -0.02, -0.01, 0.01, 0.0, 0.02, 0.03, 0.01, 0.0])

    if not machines:
        base_temp, base_vib, base_pres, base_rpm = 65.0, 3.0, 6.8, 1950.0
    else:
        df = pd.DataFrame(machines)
        base_temp = float(df["temperature"].mean())
        base_vib = float(df["vibration"].mean())
        base_pres = float(df["pressure"].mean())
        base_rpm = float(df["rotationalSpeed"].mean())

    points: list[dict[str, Any]] = []
    for ts, delta in zip(labels, wave):
        points.append(
            {
                "timestamp": ts,
                "temperature": round(base_temp * (1.0 + float(delta)), 1),
                "vibration": round(max(0.5, base_vib * (1.0 + float(delta) * 1.4)), 2),
                "pressure": round(max(1.0, base_pres * (1.0 + float(delta) * 0.5)), 2),
                "rotationalSpeed": int(round(base_rpm * (1.0 + float(delta) * 0.25))),
            }
        )
    return points


def derive_alerts(machines: list[dict[str, Any]], acknowledged_map: dict[str, bool] | None = None) -> list[dict[str, Any]]:
    ack = acknowledged_map or {}
    alerts: list[dict[str, Any]] = []

    for m in machines:
        evaluation = evaluate_machine_sensors(
            temperature=m["temperature"],
            vibration=m["vibration"],
            pressure=m["pressure"],
            rotational_speed=m["rotationalSpeed"],
            thresholds=m.get("thresholds"),
        )
        for sensor in evaluation["abnormalSensors"]:
            alert_id = f"ALT-{m['id']}-{sensor['parameter'][:3].upper()}"
            alerts.append(
                {
                    "id": alert_id,
                    "machineId": m["id"],
                    "machineName": m["name"],
                    "severity": sensor["severity"],
                    "parameter": sensor["parameter"],
                    "reading": f"{sensor['currentValue']} {sensor['unit']}",
                    "threshold": sensor["nominalRange"],
                    "message": (
                        f"{sensor['parameter']} measured at {sensor['currentValue']} "
                        f"{sensor['unit']} (nominal {sensor['nominalRange']})"
                    ),
                    "timestamp": m.get("lastUpdated", utc_short_time()),
                    "acknowledged": bool(ack.get(alert_id, False)),
                }
            )

    alerts.sort(key=lambda item: (0 if item["severity"] == "critical" else 1, item["machineId"]))
    return alerts


def derive_baseline_predictions(
    machines: list[dict[str, Any]],
    evaluated_at: str | None = None,
    id_prefix: str = "BASE",
) -> list[dict[str, Any]]:
    """Compute transparent, deterministic ISO/OEM threshold baseline risk assessments."""
    ts = evaluated_at or utc_now_label()
    results: list[dict[str, Any]] = []

    for m in machines:
        evaluation = evaluate_machine_sensors(
            temperature=m["temperature"],
            vibration=m["vibration"],
            pressure=m["pressure"],
            rotational_speed=m["rotationalSpeed"],
            thresholds=m.get("thresholds"),
        )
        risk_pct = int(np.clip(100 - evaluation["healthIndex"], 4, 96))

        if risk_pct >= 65:
            risk_level = "critical"
        elif risk_pct >= 40:
            risk_level = "high"
        elif risk_pct >= 18:
            risk_level = "moderate"
        else:
            risk_level = "low"

        params = [s["parameter"] for s in evaluation["abnormalSensors"]]
        predicted_condition = "Operating within nominal OEM envelope"
        horizon_hours: int | None = None

        if "Vibration" in params and "Temperature" in params:
            predicted_condition = "Bearing wear & thermal overload risk"
            horizon_hours = 18 if risk_level == "critical" else 72
        elif "Vibration" in params:
            predicted_condition = "Shaft misalignment or rotor imbalance risk"
            horizon_hours = 24 if risk_level == "critical" else 96
        elif "Temperature" in params:
            predicted_condition = "Lubrication degradation or cooling fault risk"
            horizon_hours = 30 if risk_level == "critical" else 110
        elif "Pressure" in params:
            predicted_condition = "Seal leakage or valve cavitation risk"
            horizon_hours = 20 if risk_level == "critical" else 84
        elif "Rotational Speed" in params:
            predicted_condition = "Drive slip or VFD load instability risk"
            horizon_hours = 120

        results.append(
            {
                "id": f"{id_prefix}-{m['id']}",
                "machineId": m["id"],
                "machineName": m["name"],
                "evaluatedAt": ts,
                "assessmentMode": "rule_baseline",
                "predictedCondition": predicted_condition,
                "baselineRiskPercent": risk_pct,
                "riskLevel": risk_level,
                "estimatedHorizonHours": horizon_hours,
                "triggeringMetrics": params if params else ["All sensors within limits"],
                "modelNote": (
                    "Deterministic Pandas/NumPy ISO-10816 & OEM threshold baseline served by FastAPI. "
                    "Not a trained black-box ML probability."
                ),
            }
        )

    results.sort(key=lambda item: item["baselineRiskPercent"], reverse=True)
    return results


def derive_root_causes(machines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    for m in machines:
        evaluation = evaluate_machine_sensors(
            temperature=m["temperature"],
            vibration=m["vibration"],
            pressure=m["pressure"],
            rotational_speed=m["rotationalSpeed"],
            thresholds=m.get("thresholds"),
        )
        abnormal = evaluation["abnormalSensors"]
        if not abnormal:
            continue

        params = {s["parameter"] for s in abnormal}
        t = {**DEFAULT_THRESHOLDS, **(m.get("thresholds") or {})}

        if "Vibration" in params and "Temperature" in params:
            primary_suspect = "Rolling-element bearing fatigue or lubrication starvation"
            possible_causes = [
                "Degraded or insufficient bearing grease causing metal-to-metal friction and heat buildup",
                "Inner/outer raceway spalling generating elevated broadband RMS vibration",
                "Coupling misalignment transferring radial load into drive-end bearings",
            ]
            verification_steps = [
                "Capture high-frequency vibration spectrum (FFT) to isolate bearing defect frequencies (BPFO/BPFI)",
                "Inspect bearing housing with an infrared thermal camera and sample lubricant for wear particles",
                "Verify shaft laser alignment tolerances during next planned stop",
            ]
            explanation = (
                f"{m['name']} ({m['id']}) exhibits concurrent thermal and vibration excursions "
                f"({m['temperature']} °C, {m['vibration']} mm/s). Elevated friction inside rotating bearings "
                "typically manifests simultaneously as rising housing temperature and higher RMS vibration velocity."
            )
        elif "Vibration" in params:
            primary_suspect = "Rotor imbalance, shaft misalignment, or structural looseness"
            possible_causes = [
                "Angular or parallel coupling misalignment between motor and driven shaft",
                "Mass imbalance from buildup or wear on impeller/spindle",
                "Loosened baseplate anchor bolts or worn elastomeric coupling inserts",
            ]
            verification_steps = [
                "Check 1x and 2x RPM harmonics via handheld vibration analyzer",
                "Inspect mounting frame bolts, shims, and coupling spiders for mechanical play",
            ]
            explanation = (
                f"{m['name']} ({m['id']}) is measuring {m['vibration']} mm/s RMS vibration against a nominal limit of "
                f"< {t['vibrationWarn']:g} mm/s while thermal readings remain controlled ({m['temperature']} °C)."
            )
        elif "Temperature" in params:
            primary_suspect = "Cooling circuit restriction or sustained overload"
            possible_causes = [
                "Fouled heat exchanger fins, clogged coolant strainer, or reduced coolant flow",
                "Operating above continuous rated load or elevated ambient intake temperature",
                "Aged lubricant viscosity breakdown reducing heat dissipation",
            ]
            verification_steps = [
                "Verify differential temperature across cooling loop and inspect coolant flow switches",
                "Audit motor current draw against nameplate full-load amps (FLA)",
            ]
            explanation = (
                f"{m['name']} ({m['id']}) reached {m['temperature']} °C (warning threshold {t['temperatureWarn']:g} °C) "
                "without proportional mechanical vibration spikes."
            )
        elif "Pressure" in params:
            is_low = m["pressure"] < t["pressureMin"]
            primary_suspect = (
                "Suction starvation, seal leakage, or worn pump/valve internals"
                if is_low
                else "Discharge line restriction or stuck pressure relief valve"
            )
            possible_causes = (
                [
                    "Worn mechanical shaft seal or leaking manifold fittings reducing operating pressure",
                    "Upstream inlet strainer blockage causing cavitation",
                ]
                if is_low
                else [
                    "Partially obstructed downstream filter, strainer, or throttling valve",
                    "Pressure regulator calibration drift or stuck relief actuator",
                ]
            )
            verification_steps = [
                "Inspect pressure gauges upstream and downstream of filters and check valves",
                "Perform visual seal inspection and test relief valve cracking pressure",
            ]
            explanation = (
                f"{m['name']} ({m['id']}) recorded {m['pressure']} bar against its operating envelope of "
                f"{t['pressureMin']:g}–{t['pressureMax']:g} bar."
            )
        else:
            primary_suspect = "Variable frequency drive (VFD) slip or belt/transmission wear"
            possible_causes = [
                "VFD frequency command drift or torque-limiting foldback under heavy load",
                "Glazed or slack drive belts causing speed loss between motor and driven shaft",
            ]
            verification_steps = [
                "Review VFD fault log and output current/frequency waveforms",
                "Measure belt tension and inspect sheaves for wear",
            ]
            explanation = (
                f"{m['name']} ({m['id']}) is running at {m['rotationalSpeed']} RPM compared to its "
                f"{int(t['rpmNominal'])} RPM nominal setpoint."
            )

        entries.append(
            {
                "id": f"RCA-{m['id']}",
                "machineId": m["id"],
                "machineName": m["name"],
                "machineType": m["type"],
                "status": evaluation["status"],
                "primarySuspect": primary_suspect,
                "possibleCauses": possible_causes,
                "abnormalSensors": abnormal,
                "engineeringExplanation": explanation,
                "verificationSteps": verification_steps,
            }
        )

    entries.sort(key=lambda item: 0 if item["status"] == "critical" else 1)
    return entries


def derive_maintenance_recommendations(machines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    recs: list[dict[str, Any]] = []
    for m in machines:
        evaluation = evaluate_machine_sensors(
            temperature=m["temperature"],
            vibration=m["vibration"],
            pressure=m["pressure"],
            rotational_speed=m["rotationalSpeed"],
            thresholds=m.get("thresholds"),
        )
        abnormal = evaluation["abnormalSensors"]
        status = evaluation["status"]

        if status == "critical":
            top_param = abnormal[0]["parameter"] if abnormal else "General Inspection"
            recs.append(
                {
                    "id": f"MNT-{m['id']}-CRIT",
                    "machineId": m["id"],
                    "machineName": m["name"],
                    "title": f"Immediate {top_param.lower()} fault inspection & corrective service",
                    "actionSummary": (
                        f"Schedule controlled shutdown for {m['name']} ({m['id']}). Inspect affected "
                        f"{' and '.join(s['parameter'].lower() for s in abnormal)} assemblies and replace worn components."
                    ),
                    "priority": "immediate",
                    "status": "pending",
                    "estimatedDowntimeHours": 4.5,
                    "suggestedWindow": "Within 12–24 hours",
                    "preventiveTip": "Add continuous condition-monitoring alert escalation and verify lubrication cycle.",
                    "relatedParameter": " / ".join(s["parameter"] for s in abnormal) or "Sensors",
                }
            )
        elif status == "attention":
            top_param = abnormal[0]["parameter"] if abnormal else "Sensor Drift"
            recs.append(
                {
                    "id": f"MNT-{m['id']}-ATTN",
                    "machineId": m["id"],
                    "machineName": m["name"],
                    "title": f"Targeted {top_param.lower()} diagnostic & alignment check",
                    "actionSummary": (
                        f"Plan diagnostic inspection during the upcoming shift changeover for {m['name']} ({m['id']}). "
                        "Confirm sensor calibration, check cooling/lubrication lines, and re-baseline tolerances."
                    ),
                    "priority": "scheduled",
                    "status": "pending",
                    "estimatedDowntimeHours": 2.0,
                    "suggestedWindow": "Within 3–5 days",
                    "preventiveTip": "Trend daily sensor deltas across shifts to catch progressive wear early.",
                    "relatedParameter": " / ".join(s["parameter"] for s in abnormal) or "Sensors",
                }
            )
        elif int(m.get("operatingHours", 0)) >= 4500:
            recs.append(
                {
                    "id": f"MNT-{m['id']}-PREV",
                    "machineId": m["id"],
                    "machineName": m["name"],
                    "title": "Routine 5,000-hour preventive service & oil analysis",
                    "actionSummary": (
                        f"{m['name']} ({m['id']}) is healthy at {int(m['operatingHours']):,} operating hours. "
                        "Collect lubricant sample, clean intake filters, and torque fasteners."
                    ),
                    "priority": "preventive",
                    "status": "pending",
                    "estimatedDowntimeHours": 1.5,
                    "suggestedWindow": "Next monthly PM window",
                    "preventiveTip": "Maintain oil sampling every 2,500 operating hours to track wear-metal baselines.",
                    "relatedParameter": "Operating Hours",
                }
            )

    rank = {"immediate": 0, "scheduled": 1, "preventive": 2}
    recs.sort(key=lambda item: rank[item["priority"]])
    return recs


def derive_ml_predictions(
    machines: list[dict[str, Any]],
    evaluated_at: str | None = None,
    id_prefix: str = "ML",
) -> list[dict[str, Any]]:
    """Run trained Random Forest & Isolation Forest models across fleet machines."""
    from ml.prediction_service import ml_service

    ts = evaluated_at or utc_now_label()
    results = [
        ml_service.predict_for_machine(m, evaluated_at=ts, id_prefix=id_prefix)
        for m in machines
    ]
    results.sort(key=lambda item: float(item.get("failureProbability", 0.0)), reverse=True)
    return results


def derive_ml_enriched_root_causes(
    machines: list[dict[str, Any]],
    ml_predictions: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Combine ML probable causes, Isolation Forest anomalies, and plant sensor excursions."""
    preds = ml_predictions if ml_predictions is not None else derive_ml_predictions(machines)
    pred_by_machine = {p["machineId"]: p for p in preds}
    base_by_machine = {r["machineId"]: r for r in derive_root_causes(machines)}

    entries: list[dict[str, Any]] = []
    for m in machines:
        mid = m["id"]
        pred = pred_by_machine.get(mid)
        base = base_by_machine.get(mid)
        is_flagged_ml = bool(
            pred
            and (
                pred.get("machineFailure") == "Yes"
                or pred.get("mlRiskLabel") in {"Medium", "High"}
                or pred.get("anomalyDetected")
            )
        )
        if not base and not is_flagged_ml:
            continue

        probable = list(pred.get("probableCauses", [])) if pred else []
        if base:
            for cause in base["possibleCauses"]:
                if cause not in probable:
                    probable.append(cause)

        verification = list(pred.get("verificationSteps", [])) if pred else []
        if base:
            for step in base["verificationSteps"]:
                if step not in verification:
                    verification.append(step)

        status_val = base["status"] if base else ("critical" if pred and pred.get("mlRiskLabel") == "High" else "attention")
        primary_suspect = (
            pred["predictedCondition"]
            if pred and pred.get("predictedCondition") and "nominal" not in pred["predictedCondition"].lower()
            else (base["primarySuspect"] if base else "Multivariate Sensor Anomaly")
        )
        explanation = (
            f"Trained Random Forest estimated {pred['failureProbability']:.1f}% failure probability "
            f"({pred['mlRiskLabel']} risk, predicted failure: {pred['machineFailure']}) and Isolation Forest "
            f"reported {'anomalous' if pred['anomalyDetected'] else 'normal'} sensor state "
            f"(score {pred['anomalyScore']:.3f}). "
            + (base["engineeringExplanation"] if base else "Review probable contributing factors and verify physically.")
            if pred
            else (base["engineeringExplanation"] if base else "")
        )

        entries.append(
            {
                "id": f"RCA-{mid}",
                "machineId": mid,
                "machineName": m["name"],
                "machineType": m["type"],
                "status": status_val,
                "primarySuspect": primary_suspect,
                "possibleCauses": probable,
                "probableCauses": probable,
                "confirmedCauses": [],
                "confirmationNote": (
                    pred.get("confirmationNote")
                    if pred and pred.get("confirmationNote")
                    else (
                        "Probable contributing factors are inferred from trained ML models and abnormal sensor readings. "
                        "Confirmed root causes require physical technician inspection."
                    )
                ),
                "anomalyDetected": bool(pred.get("anomalyDetected", False)) if pred else False,
                "anomalyScore": pred.get("anomalyScore") if pred else None,
                "predictedFailureCategory": pred.get("predictedCondition") if pred else None,
                "failureProbability": pred.get("failureProbability") if pred else None,
                "mlRiskLabel": pred.get("mlRiskLabel") if pred else None,
                "abnormalFeatures": pred.get("abnormalFeatures", []) if pred else [],
                "abnormalSensors": base["abnormalSensors"] if base else [],
                "engineeringExplanation": explanation,
                "verificationSteps": verification,
            }
        )

    entries.sort(
        key=lambda item: (
            0 if item["status"] == "critical" else 1,
            -(float(item.get("failureProbability") or 0.0)),
        )
    )
    return entries


def derive_ml_enriched_maintenance(
    machines: list[dict[str, Any]],
    ml_predictions: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Build prioritized maintenance recommendations driven by trained ML failure categories & sensor status."""
    preds = ml_predictions if ml_predictions is not None else derive_ml_predictions(machines)
    pred_by_machine = {p["machineId"]: p for p in preds}
    recs: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    for m in machines:
        mid = m["id"]
        pred = pred_by_machine.get(mid)
        if pred and pred.get("recommendedActions"):
            # Include ML-generated actions for flagged / high-wear assets
            is_actionable = (
                pred.get("machineFailure") == "Yes"
                or pred.get("mlRiskLabel") in {"Medium", "High"}
                or pred.get("anomalyDetected")
                or m.get("status") != "healthy"
                or int(m.get("operatingHours", 0)) >= 4500
            )
            if is_actionable:
                for action in pred["recommendedActions"]:
                    act_id = str(action["id"])
                    if act_id in seen_ids:
                        continue
                    seen_ids.add(act_id)
                    recs.append({**action, "sourceMode": "ml_random_forest"})

    # Ensure any sensor-critical asset without an ML action still gets covered
    existing_machine_ids = {r["machineId"] for r in recs}
    for fallback in derive_maintenance_recommendations(machines):
        if fallback["machineId"] not in existing_machine_ids:
            recs.append({**fallback, "sourceMode": "sensor_threshold"})

    rank = {"immediate": 0, "scheduled": 1, "preventive": 2}
    recs.sort(key=lambda item: (rank[item["priority"]], item["machineId"]))
    return recs


def parse_and_validate_upload_bytes(
    content: bytes,
    filename: str,
    ingest_mode: str = "preview",
) -> dict[str, Any]:
    """Read CSV or Excel bytes into a Pandas DataFrame, validate schemas & numeric ranges via NumPy."""
    safe_name = filename.strip() or "uploaded_dataset.csv"
    lower = safe_name.lower()

    if lower.endswith(".csv"):
        df = pd.read_csv(io.BytesIO(content))
    elif lower.endswith((".xlsx", ".xls")):
        df = pd.read_excel(io.BytesIO(content), engine="openpyxl")
    else:
        return {
            "fileName": safe_name,
            "fileSizeBytes": len(content),
            "totalRows": 0,
            "validRows": 0,
            "invalidRows": 0,
            "columns": [],
            "missingRequiredColumns": [],
            "issues": [
                {
                    "row": 0,
                    "field": "file",
                    "severity": "error",
                    "message": "Unsupported file format. Upload a .csv, .xlsx, or .xls file.",
                }
            ],
            "previewRows": [],
            "isValid": False,
            "persisted": False,
            "ingestMode": ingest_mode,
        }

    # Drop completely blank rows
    df = df.dropna(how="all").reset_index(drop=True)

    normalized_cols: list[str] = []
    rename_map: dict[Any, str] = {}
    for col in df.columns:
        norm = normalize_header_key(str(col))
        rename_map[col] = norm
        if norm not in normalized_cols:
            normalized_cols.append(norm)

    df = df.rename(columns=rename_map)

    missing_required = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    issues: list[dict[str, Any]] = []
    preview_rows: list[dict[str, Any]] = []
    invalid_rows = 0

    if len(df) == 0:
        issues.append(
            {
                "row": 0,
                "field": "file",
                "severity": "error",
                "message": "Uploaded file contains no data rows.",
            }
        )

    if missing_required:
        issues.append(
            {
                "row": 1,
                "field": ", ".join(missing_required),
                "severity": "error",
                "message": f"Missing required columns: {', '.join(missing_required)}",
            }
        )

    if not missing_required and len(df) > 0:
        # Vectorized numeric coercion with Pandas
        temp_series = pd.to_numeric(df["temperature"], errors="coerce")
        vib_series = pd.to_numeric(df["vibration"], errors="coerce")
        pres_series = pd.to_numeric(df["pressure"], errors="coerce")
        rpm_series = pd.to_numeric(df["rotational_speed"], errors="coerce")

        for idx in range(len(df)):
            row_num = idx + 2
            row_errors = False

            raw_id = df.at[idx, "machine_id"]
            machine_id = "" if pd.isna(raw_id) else str(raw_id).strip()
            if not machine_id or not re.match(r"^[A-Za-z0-9_-]{2,32}$", machine_id):
                issues.append(
                    {
                        "row": row_num,
                        "field": "machine_id",
                        "severity": "error",
                        "message": f"Machine ID '{machine_id}' must be 2–32 alphanumeric/dash/underscore characters.",
                    }
                )
                row_errors = True

            temp_val = temp_series.iat[idx]
            vib_val = vib_series.iat[idx]
            pres_val = pres_series.iat[idx]
            rpm_val = rpm_series.iat[idx]

            if pd.isna(temp_val) or not np.isfinite(temp_val) or temp_val < -40 or temp_val > 250:
                issues.append(
                    {
                        "row": row_num,
                        "field": "temperature",
                        "severity": "error",
                        "message": f"Temperature '{df.at[idx, 'temperature']}' must be between -40 and 250 °C.",
                    }
                )
                row_errors = True

            if pd.isna(vib_val) or not np.isfinite(vib_val) or vib_val < 0 or vib_val > 100:
                issues.append(
                    {
                        "row": row_num,
                        "field": "vibration",
                        "severity": "error",
                        "message": f"Vibration '{df.at[idx, 'vibration']}' must be between 0 and 100 mm/s.",
                    }
                )
                row_errors = True

            if pd.isna(pres_val) or not np.isfinite(pres_val) or pres_val < 0 or pres_val > 200:
                issues.append(
                    {
                        "row": row_num,
                        "field": "pressure",
                        "severity": "error",
                        "message": f"Pressure '{df.at[idx, 'pressure']}' must be between 0 and 200 bar.",
                    }
                )
                row_errors = True

            if pd.isna(rpm_val) or not np.isfinite(rpm_val) or rpm_val < 0 or rpm_val > 30000:
                issues.append(
                    {
                        "row": row_num,
                        "field": "rotational_speed",
                        "severity": "error",
                        "message": f"Rotational speed '{df.at[idx, 'rotational_speed']}' must be between 0 and 30,000 RPM.",
                    }
                )
                row_errors = True

            if row_errors:
                invalid_rows += 1
                continue

            rpm_float = float(rpm_val)
            rpm_nominal = 3600.0 if rpm_float > 3200 else (750.0 if rpm_float < 900 else 1800.0)

            name_val = df.at[idx, "machine_name"] if "machine_name" in df.columns else None
            type_val = df.at[idx, "machine_type"] if "machine_type" in df.columns else None
            loc_val = df.at[idx, "location"] if "location" in df.columns else None

            machine_doc = enrich_machine_document(
                {
                    "id": machine_id,
                    "name": (
                        str(name_val).strip()
                        if name_val is not None and not pd.isna(name_val) and str(name_val).strip()
                        else f"{machine_id} Unit"
                    ),
                    "type": (
                        str(type_val).strip()
                        if type_val is not None and not pd.isna(type_val) and str(type_val).strip()
                        else "Industrial Asset"
                    ),
                    "location": (
                        str(loc_val).strip()
                        if loc_val is not None and not pd.isna(loc_val) and str(loc_val).strip()
                        else "Uploaded Dataset"
                    ),
                    "temperature": float(temp_val),
                    "vibration": float(vib_val),
                    "pressure": float(pres_val),
                    "rotationalSpeed": int(round(rpm_float)),
                    "operatingHours": 3200,
                    "lastMaintenanceDate": "2026-10-15",
                    "lastUpdated": utc_short_time(),
                    "thresholds": {**DEFAULT_THRESHOLDS, "rpmNominal": rpm_nominal},
                    "source": "uploaded",
                }
            )
            preview_rows.append(machine_doc)

    is_valid = len(missing_required) == 0 and len(preview_rows) > 0
    return {
        "fileName": safe_name,
        "fileSizeBytes": len(content),
        "totalRows": int(len(df)),
        "validRows": len(preview_rows),
        "invalidRows": invalid_rows,
        "columns": normalized_cols,
        "missingRequiredColumns": missing_required,
        "issues": issues,
        "previewRows": preview_rows,
        "isValid": is_valid,
        "persisted": False,
        "ingestMode": ingest_mode,
    }
