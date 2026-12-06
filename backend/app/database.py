"""MongoDB persistence layer using PyMongo with explicit env-var credentials."""

from __future__ import annotations

import logging
from typing import Any

from pymongo import DESCENDING, MongoClient
from pymongo.database import Database
from pymongo.errors import PyMongoError

from .analytics import (
    derive_alerts,
    derive_ml_predictions,
    enrich_machine_document,
    utc_now_label,
)
from .config import Settings
from .seed_data import SAMPLE_MACHINE_SEEDS

logger = logging.getLogger("predictive_maintenance.db")


class MongoRepository:
    """Encapsulates MongoDB collections for machines, predictions, and alerts."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._client: Any = None
        self._db: Database[Any] | None = None
        self.storage_backend: str = "disconnected"

    def connect(self) -> None:
        """Connect to MongoDB via MONGODB_URI; optionally use in-memory mongomock in local dev."""
        try:
            client: MongoClient[Any] = MongoClient(
                self._settings.mongodb_uri,
                serverSelectionTimeoutMS=600,
                connectTimeoutMS=600,
            )
            client.admin.command("ping")
            self._client = client
            self._db = client[self._settings.mongodb_db_name]
            self.storage_backend = "mongodb"
            logger.info("Connected to MongoDB database '%s'.", self._settings.mongodb_db_name)
        except PyMongoError as exc:
            if not self._settings.allow_inmemory_mongo_fallback:
                logger.error("MongoDB connection failed and fallback is disabled.")
                raise RuntimeError(
                    "Unable to connect to MongoDB. Verify MONGODB_URI environment variable."
                ) from exc

            import mongomock

            logger.info(
                "Local MongoDB not detected (%s); using in-memory mongomock for local development.",
                type(exc).__name__,
            )
            self._client = mongomock.MongoClient()
            self._db = self._client[self._settings.mongodb_db_name]
            self.storage_backend = "mongodb_inmemory_dev"

        self._ensure_indexes()
        self._seed_if_empty()

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None
            self._db = None

    @property
    def db(self) -> Database[Any]:
        if self._db is None:
            raise RuntimeError("Database connection is not initialized.")
        return self._db

    def _ensure_indexes(self) -> None:
        self.db.machines.create_index("id", unique=True)
        self.db.predictions.create_index([("createdOrder", DESCENDING)])
        self.db.predictions.create_index("machineId")
        self.db.alerts.create_index("id", unique=True)
        self.db.alerts.create_index("machineId")

    def _seed_if_empty(self) -> None:
        if self.db.machines.count_documents({}) > 0:
            return

        seeded_machines = [enrich_machine_document(item) for item in SAMPLE_MACHINE_SEEDS]
        if seeded_machines:
            self.db.machines.insert_many([dict(m) for m in seeded_machines])
            self.sync_alerts_from_machines(seeded_machines)
            initial_preds = derive_ml_predictions(
                seeded_machines, evaluated_at=utc_now_label(), id_prefix="INIT-ML"
            )[:6]
            self.store_predictions(initial_preds)

    # --- Machines ---
    def list_machines(self, status: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if status in {"healthy", "attention", "critical"}:
            query["status"] = status
        docs = list(self.db.machines.find(query, {"_id": 0}))
        docs.sort(key=lambda m: (m.get("healthIndex", 100), m.get("id", "")))
        return docs

    def get_machines_by_ids(self, machine_ids: list[str]) -> list[dict[str, Any]]:
        if not machine_ids:
            return []
        return list(self.db.machines.find({"id": {"$in": list(machine_ids)}}, {"_id": 0}))

    def upsert_machine(self, machine_doc: dict[str, Any]) -> dict[str, Any]:
        doc = enrich_machine_document(machine_doc)
        self.db.machines.update_one({"id": doc["id"]}, {"$set": doc}, upsert=True)
        self.sync_alerts_from_machines(self.list_machines())
        return doc

    def bulk_ingest_machines(
        self,
        machines: list[dict[str, Any]],
        mode: str = "merge",
    ) -> list[dict[str, Any]]:
        if mode == "replace":
            self.db.machines.delete_many({})
            self.db.alerts.delete_many({})

        stored: list[dict[str, Any]] = []
        for item in machines:
            doc = enrich_machine_document(item)
            self.db.machines.update_one({"id": doc["id"]}, {"$set": doc}, upsert=True)
            stored.append(doc)

        all_machines = self.list_machines()
        self.sync_alerts_from_machines(all_machines)
        return stored

    # --- Alerts ---
    def sync_alerts_from_machines(self, machines: list[dict[str, Any]]) -> list[dict[str, Any]]:
        existing = {
            doc["id"]: bool(doc.get("acknowledged", False))
            for doc in self.db.alerts.find({}, {"_id": 0, "id": 1, "acknowledged": 1})
        }
        computed_alerts = derive_alerts(machines, acknowledged_map=existing)
        active_ids = {a["id"] for a in computed_alerts}

        # Remove resolved alerts no longer exceeding limits
        if active_ids:
            self.db.alerts.delete_many({"id": {"$nin": list(active_ids)}})
        else:
            self.db.alerts.delete_many({})

        for alert in computed_alerts:
            self.db.alerts.update_one({"id": alert["id"]}, {"$set": alert}, upsert=True)

        return computed_alerts

    def list_alerts(self, severity: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if severity in {"attention", "critical"}:
            query["severity"] = severity
        docs = list(self.db.alerts.find(query, {"_id": 0}))
        docs.sort(key=lambda a: (0 if a.get("severity") == "critical" else 1, a.get("machineId", "")))
        return docs

    def toggle_alert_acknowledged(self, alert_id: str) -> dict[str, Any] | None:
        current = self.db.alerts.find_one({"id": alert_id}, {"_id": 0})
        if not current:
            return None
        next_ack = not bool(current.get("acknowledged", False))
        self.db.alerts.update_one({"id": alert_id}, {"$set": {"acknowledged": next_ack}})
        current["acknowledged"] = next_ack
        return current

    # --- Predictions ---
    def store_predictions(self, records: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not records:
            return []
        base_order = self.db.predictions.count_documents({})
        docs_to_insert: list[dict[str, Any]] = []
        for idx, rec in enumerate(records):
            doc = dict(rec)
            doc["createdOrder"] = base_order + len(records) - idx
            docs_to_insert.append(doc)
        self.db.predictions.insert_many(docs_to_insert)
        return records

    def list_predictions(
        self,
        machine_id: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        query: dict[str, Any] = {}
        if machine_id:
            query["machineId"] = machine_id
        cursor = (
            self.db.predictions.find(query, {"_id": 0, "createdOrder": 0})
            .sort("createdOrder", DESCENDING)
            .limit(max(1, min(limit, 200)))
        )
        return list(cursor)
