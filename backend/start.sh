#!/usr/bin/env sh
set -eu

echo "[start.sh] Применение миграций Alembic..."
alembic upgrade head

echo "[start.sh] Запуск идемпотентного сида демо-данных..."
python -m app.services.seed

echo "[start.sh] Запуск сервера Uvicorn на порту ${PORT:-8000}..."
exec uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
