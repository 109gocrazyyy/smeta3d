import json
from pathlib import Path
from typing import Annotated, Any

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

_PARENTS = Path(__file__).resolve().parents
ROOT_DIR = _PARENTS[3] if len(_PARENTS) > 3 else _PARENTS[-1]
ENV_FILE = ROOT_DIR / ".env"

DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]


def parse_cors_origins(value: Any) -> list[str]:
    """Устойчиво разбирает CORS_ORIGINS из JSON-массива, строки через запятую или списка."""
    if value is None:
        return list(DEFAULT_CORS_ORIGINS)

    items: list[str]
    if isinstance(value, str):
        raw = value.strip()
        if not raw:
            return []
        if raw.startswith("["):
            try:
                parsed = json.loads(raw)
                if isinstance(parsed, list):
                    items = [str(item) for item in parsed]
                else:
                    items = [str(parsed)]
            except json.JSONDecodeError:
                items = raw.strip("[]").split(",")
        else:
            items = raw.split(",")
    elif isinstance(value, (list, tuple, set)):
        items = [str(item) for item in value]
    else:
        items = [str(value)]

    cleaned: list[str] = []
    for item in items:
        origin = item.strip().strip('"').strip("'").rstrip("/")
        if origin and origin not in cleaned:
            cleaned.append(origin)
    return cleaned


class Settings(BaseSettings):
    """Настройки приложения, загружаемые из переменных окружения и корневого .env."""

    DATABASE_URL: str = ""
    JWT_SECRET: str = "dev-secret-change-in-production"
    CORS_ORIGINS: Annotated[list[str], NoDecode] = DEFAULT_CORS_ORIGINS.copy()

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def _clean_database_url(cls, value: Any) -> str:
        if value is None:
            return ""
        return str(value).strip().strip('"').strip("'")

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def _validate_cors_origins(cls, value: Any) -> list[str]:
        return parse_cors_origins(value)

    @property
    def cors_origins_list(self) -> list[str]:
        """Возвращает список разрешённых CORS-источников."""
        return list(self.CORS_ORIGINS)


settings = Settings()
