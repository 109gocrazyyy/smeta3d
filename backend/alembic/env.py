import asyncio
import os
import sys
from logging.config import fileConfig
from pathlib import Path

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

# Гарантируем доступность пакета app независимо от текущей рабочей директории
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings  # noqa: E402
from app.core.database import prepare_async_database_url  # noqa: E402
from app.models import Base  # noqa: E402

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def get_database_url_and_connect_args() -> tuple[str, dict[str, object]]:
    """Всегда берёт DATABASE_URL из окружения/settings (не из alembic.ini) и готовит SSL для asyncpg."""
    raw_url = (os.getenv("DATABASE_URL") or settings.DATABASE_URL or "").strip()
    if not raw_url:
        raise RuntimeError(
            "Переменная окружения DATABASE_URL не задана. "
            "Укажите её в окружении деплоя или корневом файле .env."
        )
    url, connect_args = prepare_async_database_url(raw_url)
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return url, connect_args


def run_migrations_offline() -> None:
    """Выполняет миграции в offline-режиме."""
    url, _ = get_database_url_and_connect_args()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
    )

    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    """Создаёт async-движок с теми же SSL-параметрами, что и приложение, и прогоняет миграции."""
    url, connect_args = get_database_url_and_connect_args()

    connectable = create_async_engine(
        url,
        poolclass=pool.NullPool,
        connect_args=connect_args,
    )

    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)

    await connectable.dispose()


def run_migrations_online() -> None:
    """Выполняет миграции в online-режиме."""
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
