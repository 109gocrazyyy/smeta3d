from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.core.config import settings
from app.core.database import async_session_factory

app = FastAPI(
    title="Смета3D API",
    version="2.0.0",
    description="API инженерного веб-приложения для расчёта стоимости 3D-печати",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
async def health() -> dict[str, str]:
    """Базовая проверка доступности сервиса."""
    return {"status": "ok"}


@app.get("/api/v1/health")
async def health_v1() -> JSONResponse:
    """Проверка состояния сервиса и подключения к PostgreSQL."""
    if async_session_factory is None:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "db": "disconnected",
                "detail": "База данных не настроена: проверьте переменную DATABASE_URL в .env",
            },
        )

    try:
        async with async_session_factory() as session:
            await session.execute(text("SELECT 1"))
        return JSONResponse(
            status_code=200,
            content={"status": "ok", "db": "connected"},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=503,
            content={
                "status": "error",
                "db": "disconnected",
                "detail": f"Ошибка подключения к PostgreSQL: {type(exc).__name__}",
            },
        )
