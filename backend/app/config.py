"""Environment-based configuration for the FastAPI backend."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

# Load backend/.env first if present, then root .env without overriding real environment vars
_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ROOT_DIR = _BACKEND_DIR.parent
load_dotenv(_BACKEND_DIR / ".env", override=False)
load_dotenv(_ROOT_DIR / ".env", override=False)


def _parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    cleaned = value.strip().lower()
    if cleaned in {"1", "true", "yes", "on"}:
        return True
    if cleaned in {"0", "false", "no", "off"}:
        return False
    return default


def _sanitize_db_name(raw_name: str | None) -> str:
    candidate = (raw_name or "").strip()
    if not candidate:
        return "predictive_maintenance_copilot"
    # MongoDB forbids spaces and / \ . " $ * < > : | ? in database names
    sanitized = re.sub(r'[\s/\\."$*<>:|?]+', "_", candidate).strip("_")
    return sanitized[:60] or "predictive_maintenance_copilot"


def _sanitize_mongo_uri(raw_uri: str | None) -> str:
    uri = (raw_uri or "").strip()
    if uri.startswith(("mongodb://", "mongodb+srv://")):
        return uri
    return "mongodb://127.0.0.1:27017"


def _parse_int(raw_val: str | None, default: int, min_val: int, max_val: int) -> int:
    try:
        parsed = int((raw_val or "").strip())
        return max(min_val, min(parsed, max_val))
    except (ValueError, TypeError):
        return default


def _parse_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    origins = [
        origin.strip().rstrip("/")
        for origin in raw.split(",")
        if origin.strip().startswith(("http://", "https://"))
    ]
    app_url = os.getenv("APP_URL", "").strip().rstrip("/")
    if app_url and app_url.startswith(("http://", "https://")) and app_url not in origins:
        origins.append(app_url)
    return origins or ["http://localhost:3000", "http://127.0.0.1:3000"]


@dataclass(frozen=True)
class Settings:
    mongodb_uri: str
    mongodb_db_name: str
    cors_origins: list[str]
    max_upload_bytes: int
    allow_inmemory_mongo_fallback: bool
    api_host: str
    api_port: int


def get_settings() -> Settings:
    max_mb = _parse_int(os.getenv("MAX_UPLOAD_MB"), default=10, min_val=1, max_val=25)
    return Settings(
        mongodb_uri=_sanitize_mongo_uri(os.getenv("MONGODB_URI")),
        mongodb_db_name=_sanitize_db_name(os.getenv("MONGODB_DB_NAME")),
        cors_origins=_parse_origins(),
        max_upload_bytes=max_mb * 1024 * 1024,
        allow_inmemory_mongo_fallback=_parse_bool(
            os.getenv("ALLOW_INMEMORY_MONGO_FALLBACK"), default=True
        ),
        api_host=os.getenv("API_HOST", "0.0.0.0"),
        api_port=_parse_int(os.getenv("FASTAPI_PORT"), default=8001, min_val=1024, max_val=65535),
    )
