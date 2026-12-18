from collections.abc import AsyncGenerator
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from app.core.config import settings


LOCAL_DB_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
ASYNCPG_SCHEME_ALIASES = frozenset(
    {"postgres", "postgresql", "postgresql+psycopg", "postgresql+psycopg2"}
)
SSL_REQUIRED_MODES = frozenset({"require", "verify-ca", "verify-full"})


def prepare_async_database_url(raw_url: str) -> tuple[str, dict[str, Any]]:
    """Приводит URL PostgreSQL к формату asyncpg и извлекает SSL-параметры для Neon/Render."""
    cleaned_raw = raw_url.strip().strip('"').strip("'")
    if not cleaned_raw:
        return "", {}

    parts = urlsplit(cleaned_raw)
    scheme = parts.scheme.lower()
    if scheme in ASYNCPG_SCHEME_ALIASES:
        scheme = "postgresql+asyncpg"

    query_params = parse_qsl(parts.query, keep_blank_values=True)
    filtered_params: list[tuple[str, str]] = []
    sslmode_value: str | None = None
    has_channel_binding = False

    for key, value in query_params:
        lower_key = key.lower()
        if lower_key == "sslmode":
            sslmode_value = value.strip().lower()
            continue
        if lower_key == "channel_binding":
            has_channel_binding = True
            continue
        filtered_params.append((key, value))

    hostname = (parts.hostname or "").lower()
    is_local_host = hostname in LOCAL_DB_HOSTS
    needs_ssl = (
        sslmode_value in SSL_REQUIRED_MODES
        or (has_channel_binding and sslmode_value != "disable")
        or ("neon.tech" in hostname and sslmode_value != "disable")
    )

    connect_args: dict[str, Any] = {}
    if needs_ssl and not is_local_host:
        connect_args["ssl"] = "require"

    clean_query = urlencode(filtered_params)
    clean_url = urlunsplit((scheme, parts.netloc, parts.path, clean_query, parts.fragment))
    return clean_url, connect_args


def _create_engine_and_session() -> tuple[AsyncEngine | None, async_sessionmaker[AsyncSession] | None]:
    if not settings.DATABASE_URL:
        return None, None

    url, connect_args = prepare_async_database_url(settings.DATABASE_URL)
    engine = create_async_engine(
        url,
        echo=False,
        pool_pre_ping=True,
        connect_args=connect_args,
    )
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    return engine, session_factory


engine, async_session_factory = _create_engine_and_session()


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """Асинхронная зависимость FastAPI для получения сессии БД."""
    if async_session_factory is None:
        raise RuntimeError("Строка подключения DATABASE_URL не настроена.")

    async with async_session_factory() as session:
        yield session
