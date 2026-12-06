"""Unit and integration tests for the AI4I 2020 ML training and inference pipeline."""

from __future__ import annotations

from pathlib import Path

from ml.prediction_service import PredictiveMaintenanceMLService
from ml.train_models import (
    DEFAULT_DATASET_PATH,
    FEATURE_COLUMNS,
    load_and_clean_dataset,
    train_and_save_models,
)


def test_dataset_cleaning_and_feature_selection() -> None:
    df, summary = load_and_clean_dataset(DEFAULT_DATASET_PATH)
    assert len(df) == 10000
    assert summary["cleanedRows"] == 10000
    assert summary["selectedFeatures"] == FEATURE_COLUMNS
    for leak_col in ("TWF", "HDF", "PWF", "OSF", "RNF", "UDI", "Product ID"):
        assert leak_col in summary["excludedLeakageColumns"]
        assert leak_col not in summary["selectedFeatures"]


def test_reproducible_training_and_saved_artifacts(tmp_path: Path) -> None:
    run1_dir = tmp_path / "run1"
    run2_dir = tmp_path / "run2"

    meta1 = train_and_save_models(dataset_path=DEFAULT_DATASET_PATH, models_dir=run1_dir)
    meta2 = train_and_save_models(dataset_path=DEFAULT_DATASET_PATH, models_dir=run2_dir)

    # Identical held-out metrics across runs confirm deterministic reproducibility
    assert meta1["failureModel"]["metrics"] == meta2["failureModel"]["metrics"]
    assert meta1["anomalyModel"]["metrics"] == meta2["anomalyModel"]["metrics"]

    # Saved model files exist
    assert (run1_dir / "random_forest_failure_model.joblib").exists()
    assert (run1_dir / "random_forest_category_model.joblib").exists()
    assert (run1_dir / "isolation_forest_anomaly_model.joblib").exists()
    assert (run1_dir / "model_metadata.json").exists()

    # Load from disk and verify inference discriminates nominal vs failure conditions
    svc = PredictiveMaintenanceMLService(models_dir=run1_dir)
    nominal = svc.predict_from_ai4i_sensors(
        air_temperature_k=298.8,
        process_temperature_k=309.4,
        rotational_speed_rpm=1550,
        torque_nm=38.0,
        tool_wear_min=55.0,
    )
    overstrain = svc.predict_from_ai4i_sensors(
        air_temperature_k=302.9,
        process_temperature_k=310.8,
        rotational_speed_rpm=1240,
        torque_nm=69.0,
        tool_wear_min=235.0,
    )

    assert nominal["machineFailure"] == "No"
    assert nominal["riskLevel"] == "Low"
    assert overstrain["machineFailure"] == "Yes"
    assert overstrain["riskLevel"] == "High"
    assert overstrain["failureProbability"] > nominal["failureProbability"] + 50.0
    assert overstrain["anomalyDetection"]["isAnomaly"] is True
    # Probable causes must never be labeled as confirmed remote causes
    assert len(overstrain["rootCauseAnalysis"]["probableCauses"]) >= 1
    assert overstrain["rootCauseAnalysis"]["confirmedCauses"] == []
    assert "physical" in overstrain["rootCauseAnalysis"]["confirmationNote"].lower()
