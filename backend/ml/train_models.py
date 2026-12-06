"""Reproducible AI4I 2020 ML training and evaluation pipeline.

Trains and persists:
1. RandomForestClassifier (binary failure prediction with class_weight balancing)
2. RandomForestClassifier (failure category classifier: HDF, PWF, OSF, TWF, RNF/None)
3. IsolationForest (unsupervised sensor anomaly detector)

Strictly prevents data leakage:
- Drops identifier and sub-failure target leakage columns (UDI, Product ID, Type,
  Machine failure, TWF, HDF, PWF, OSF, RNF) before modeling.
- Performs stratified train/test split BEFORE fitting imputers, scalers, or models.
- Computes all evaluation metrics strictly on the held-out 20% test set.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DATASET_PATH = BACKEND_DIR / "data" / "ai4i2020.csv"
MODELS_DIR = BACKEND_DIR / "models"

RF_FAILURE_MODEL_PATH = MODELS_DIR / "random_forest_failure_model.joblib"
RF_CATEGORY_MODEL_PATH = MODELS_DIR / "random_forest_category_model.joblib"
ISO_FOREST_MODEL_PATH = MODELS_DIR / "isolation_forest_anomaly_model.joblib"
METADATA_PATH = MODELS_DIR / "model_metadata.json"

FEATURE_COLUMNS: list[str] = [
    "Air temperature [K]",
    "Process temperature [K]",
    "Rotational speed [rpm]",
    "Torque [Nm]",
    "Tool wear [min]",
]

FEATURE_KEY_MAP: dict[str, str] = {
    "Air temperature [K]": "airTemperatureK",
    "Process temperature [K]": "processTemperatureK",
    "Rotational speed [rpm]": "rotationalSpeedRpm",
    "Torque [Nm]": "torqueNm",
    "Tool wear [min]": "toolWearMin",
}

TARGET_COLUMN = "Machine failure"
FAILURE_MODE_COLUMNS = ["TWF", "HDF", "PWF", "OSF", "RNF"]
RANDOM_STATE = 42


def _derive_failure_category(row: pd.Series) -> str:
    """Map AI4I 2020 failure mode indicators to a single primary failure category label."""
    if int(row.get(TARGET_COLUMN, 0)) == 0:
        return "No Failure"
    if int(row.get("HDF", 0)) == 1:
        return "Heat Dissipation Failure (HDF)"
    if int(row.get("PWF", 0)) == 1:
        return "Power Failure (PWF)"
    if int(row.get("OSF", 0)) == 1:
        return "Overstrain Failure (OSF)"
    if int(row.get("TWF", 0)) == 1:
        return "Tool Wear Failure (TWF)"
    if int(row.get("RNF", 0)) == 1:
        return "Random Failure (RNF)"
    return "General Mechanical Failure"


def load_and_clean_dataset(dataset_path: Path = DEFAULT_DATASET_PATH) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Load AI4I 2020 CSV, handle missing values, remove duplicates, and validate schema."""
    if not dataset_path.exists():
        raise FileNotFoundError(
            f"AI4I 2020 dataset not found at '{dataset_path}'. "
            "Place ai4i2020.csv inside backend/data/."
        )

    # Read with utf-8-sig to strip any UTF-8 BOM from UCI repository CSV
    raw_df = pd.read_csv(dataset_path, encoding="utf-8-sig")
    raw_df.columns = [str(col).strip() for col in raw_df.columns]

    required_cols = set(FEATURE_COLUMNS + [TARGET_COLUMN])
    missing_cols = sorted(required_cols - set(raw_df.columns))
    if missing_cols:
        raise ValueError(f"Dataset is missing required AI4I columns: {missing_cols}")

    raw_rows = int(len(raw_df))
    missing_values_before = int(raw_df[FEATURE_COLUMNS + [TARGET_COLUMN]].isna().sum().sum())

    # Coerce numeric columns cleanly (non-numeric strings become NaN -> imputed inside pipeline)
    cleaned = raw_df.copy()
    for col in FEATURE_COLUMNS + [TARGET_COLUMN]:
        cleaned[col] = pd.to_numeric(cleaned[col], errors="coerce")

    for mode_col in FAILURE_MODE_COLUMNS:
        if mode_col in cleaned.columns:
            cleaned[mode_col] = pd.to_numeric(cleaned[mode_col], errors="coerce").fillna(0).astype(int)
        else:
            cleaned[mode_col] = 0

    # Drop rows with missing target label
    cleaned = cleaned.dropna(subset=[TARGET_COLUMN]).copy()
    cleaned[TARGET_COLUMN] = cleaned[TARGET_COLUMN].astype(int)

    # Remove duplicate records (exact duplicates and duplicate Product IDs if present)
    before_dedup = int(len(cleaned))
    cleaned = cleaned.drop_duplicates()
    if "Product ID" in cleaned.columns:
        cleaned = cleaned.drop_duplicates(subset=["Product ID"], keep="first")
    duplicates_removed = before_dedup - int(len(cleaned))

    cleaned = cleaned.reset_index(drop=True)

    cleaning_summary = {
        "datasetName": "AI4I 2020 Predictive Maintenance Dataset (UCI ML Repository)",
        "datasetFile": dataset_path.name,
        "rawRows": raw_rows,
        "cleanedRows": int(len(cleaned)),
        "missingValuesDetected": missing_values_before,
        "missingValueStrategy": "Median imputation fit strictly on training split (SimpleImputer)",
        "duplicatesRemoved": duplicates_removed,
        "selectedFeatures": FEATURE_COLUMNS,
        "excludedLeakageColumns": ["UDI", "Product ID", "Type", "TWF", "HDF", "PWF", "OSF", "RNF"],
    }
    return cleaned, cleaning_summary


def compute_training_feature_stats(x_train: pd.DataFrame) -> dict[str, dict[str, float]]:
    """Compute baseline sensor distribution stats strictly from X_train (no test leakage)."""
    stats: dict[str, dict[str, float]] = {}
    for col in FEATURE_COLUMNS:
        series = x_train[col].dropna()
        stats[col] = {
            "mean": round(float(series.mean()), 4),
            "std": round(float(series.std(ddof=0)) or 1.0, 4),
            "min": round(float(series.min()), 4),
            "p05": round(float(series.quantile(0.05)), 4),
            "median": round(float(series.median()), 4),
            "p95": round(float(series.quantile(0.95)), 4),
            "max": round(float(series.max()), 4),
        }

    # Physical interaction baselines computed strictly from X_train
    temp_diff = (x_train["Process temperature [K]"] - x_train["Air temperature [K]"]).dropna()
    power_w = (
        x_train["Torque [Nm]"] * x_train["Rotational speed [rpm]"] * (2.0 * np.pi / 60.0)
    ).dropna()
    overstrain = (x_train["Tool wear [min]"] * x_train["Torque [Nm]"]).dropna()

    stats["Temperature delta [K]"] = {
        "mean": round(float(temp_diff.mean()), 4),
        "std": round(float(temp_diff.std(ddof=0)) or 1.0, 4),
        "p05": round(float(temp_diff.quantile(0.05)), 4),
        "p95": round(float(temp_diff.quantile(0.95)), 4),
    }
    stats["Mechanical power [W]"] = {
        "mean": round(float(power_w.mean()), 4),
        "std": round(float(power_w.std(ddof=0)) or 1.0, 4),
        "p05": round(float(power_w.quantile(0.05)), 4),
        "p95": round(float(power_w.quantile(0.95)), 4),
    }
    stats["Overstrain index [min*Nm]"] = {
        "mean": round(float(overstrain.mean()), 4),
        "std": round(float(overstrain.std(ddof=0)) or 1.0, 4),
        "p05": round(float(overstrain.quantile(0.05)), 4),
        "p95": round(float(overstrain.quantile(0.95)), 4),
    }
    return stats


def train_and_save_models(
    dataset_path: Path = DEFAULT_DATASET_PATH,
    models_dir: Path = MODELS_DIR,
) -> dict[str, Any]:
    """Train Random Forest & Isolation Forest pipelines on AI4I 2020 and persist artifacts."""
    df, cleaning_summary = load_and_clean_dataset(dataset_path)

    X = df[FEATURE_COLUMNS].copy()
    y_failure = df[TARGET_COLUMN].copy()
    y_category = df.apply(_derive_failure_category, axis=1)

    # Stratified split BEFORE fitting any preprocessing transforms (zero leakage)
    X_train, X_test, y_train, y_test, y_cat_train, y_cat_test = train_test_split(
        X,
        y_failure,
        y_category,
        test_size=0.20,
        random_state=RANDOM_STATE,
        stratify=y_failure,
    )

    # 1. Primary Failure Prediction Pipeline: Random Forest with imbalanced class weighting
    rf_failure_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=300,
                    max_depth=16,
                    min_samples_split=4,
                    min_samples_leaf=2,
                    class_weight="balanced_subsample",
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                ),
            ),
        ]
    )
    rf_failure_pipeline.fit(X_train, y_train)

    y_pred = rf_failure_pipeline.predict(X_test)
    y_proba = rf_failure_pipeline.predict_proba(X_test)[:, 1]

    cm = confusion_matrix(y_test, y_pred, labels=[0, 1])
    tn, fp, fn, tp = (int(cm[0, 0]), int(cm[0, 1]), int(cm[1, 0]), int(cm[1, 1]))

    rf_metrics = {
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
        "f1Score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
        "rocAuc": round(float(roc_auc_score(y_test, y_proba)), 4),
        "confusionMatrix": {
            "labels": ["No Failure (0)", "Failure (1)"],
            "matrix": [[tn, fp], [fn, tp]],
            "trueNegatives": tn,
            "falsePositives": fp,
            "falseNegatives": fn,
            "truePositives": tp,
        },
    }

    rf_clf: RandomForestClassifier = rf_failure_pipeline.named_steps["classifier"]
    feature_importances = [
        {
            "feature": col,
            "key": FEATURE_KEY_MAP[col],
            "importance": round(float(imp), 4),
            "importancePercent": round(float(imp) * 100.0, 2),
        }
        for col, imp in zip(FEATURE_COLUMNS, rf_clf.feature_importances_)
    ]
    feature_importances.sort(key=lambda item: item["importance"], reverse=True)

    # 2. Failure Category Pipeline (trained strictly on X_train)
    rf_category_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=200,
                    max_depth=16,
                    min_samples_leaf=2,
                    class_weight="balanced_subsample",
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                ),
            ),
        ]
    )
    rf_category_pipeline.fit(X_train, y_cat_train)
    cat_accuracy = round(float(accuracy_score(y_cat_test, rf_category_pipeline.predict(X_test))), 4)

    # 3. Unsupervised Anomaly Detection Pipeline: Isolation Forest (fit strictly on X_train)
    failure_rate = float(y_train.mean())
    contamination = min(0.10, max(0.03, round(failure_rate * 1.5, 4)))
    iso_pipeline = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
            (
                "detector",
                IsolationForest(
                    n_estimators=200,
                    contamination=contamination,
                    random_state=RANDOM_STATE,
                    n_jobs=-1,
                ),
            ),
        ]
    )
    iso_pipeline.fit(X_train)

    test_iso_preds = iso_pipeline.predict(X_test)  # -1 = anomaly, 1 = normal
    test_iso_scores = iso_pipeline.decision_function(X_test)
    anomaly_mask = test_iso_preds == -1
    actual_failure_mask = y_test.to_numpy() == 1
    anomalies_flagged = int(anomaly_mask.sum())
    failures_flagged_as_anomaly = int((anomaly_mask & actual_failure_mask).sum())
    total_test_failures = int(actual_failure_mask.sum())

    iso_metrics = {
        "contamination": contamination,
        "testAnomaliesFlagged": anomalies_flagged,
        "testAnomalyRatePercent": round((anomalies_flagged / max(1, len(X_test))) * 100.0, 2),
        "failuresCapturedByAnomalyDetector": failures_flagged_as_anomaly,
        "totalTestFailures": total_test_failures,
        "failureAnomalyOverlapPercent": round(
            (failures_flagged_as_anomaly / max(1, total_test_failures)) * 100.0, 2
        ),
        "meanDecisionScore": round(float(np.mean(test_iso_scores)), 4),
    }

    feature_stats = compute_training_feature_stats(X_train)

    metadata: dict[str, Any] = {
        "modelVersion": "ai4i-rf-iso-v1.0",
        "trainedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC"),
        "randomState": RANDOM_STATE,
        "dataset": {
            **cleaning_summary,
            "trainSamples": int(len(X_train)),
            "testSamples": int(len(X_test)),
            "testSplitRatio": 0.20,
            "classDistribution": {
                "totalNoFailure": int((y_failure == 0).sum()),
                "totalFailure": int((y_failure == 1).sum()),
                "failureRatePercent": round(float(y_failure.mean()) * 100.0, 2),
                "trainFailures": int((y_train == 1).sum()),
                "testFailures": int((y_test == 1).sum()),
                "imbalanceHandling": "class_weight='balanced_subsample' + stratified train/test split",
            },
        },
        "failureModel": {
            "algorithm": "RandomForestClassifier (scikit-learn)",
            "hyperparameters": {
                "n_estimators": 300,
                "max_depth": 16,
                "min_samples_split": 4,
                "min_samples_leaf": 2,
                "class_weight": "balanced_subsample",
                "random_state": RANDOM_STATE,
            },
            "metrics": rf_metrics,
            "categoryClassifierAccuracy": cat_accuracy,
            "featureImportances": feature_importances,
            "riskThresholds": {
                "low": "< 25% failure probability",
                "medium": "25% to < 60% failure probability",
                "high": ">= 60% failure probability",
            },
        },
        "anomalyModel": {
            "algorithm": "IsolationForest (scikit-learn)",
            "hyperparameters": {
                "n_estimators": 200,
                "contamination": contamination,
                "random_state": RANDOM_STATE,
            },
            "metrics": iso_metrics,
        },
        "trainingFeatureStats": feature_stats,
    }

    models_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump(rf_failure_pipeline, models_dir / RF_FAILURE_MODEL_PATH.name, compress=3)
    joblib.dump(rf_category_pipeline, models_dir / RF_CATEGORY_MODEL_PATH.name, compress=3)
    joblib.dump(iso_pipeline, models_dir / ISO_FOREST_MODEL_PATH.name, compress=3)
    (models_dir / METADATA_PATH.name).write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    return metadata


if __name__ == "__main__":
    summary = train_and_save_models()
    m = summary["failureModel"]["metrics"]
    print(
        f"Trained AI4I 2020 models successfully: "
        f"Accuracy={m['accuracy']:.4f}, Precision={m['precision']:.4f}, "
        f"Recall={m['recall']:.4f}, F1={m['f1Score']:.4f}, ROC-AUC={m['rocAuc']:.4f}, "
        f"CM={m['confusionMatrix']['matrix']}"
    )
