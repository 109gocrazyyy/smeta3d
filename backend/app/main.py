from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from app.api.v1 import api_v1_router
from app.core.config import settings
from app.core.database import async_session_factory

app = FastAPI(
    title="Смета3D API",
    version="2.0.0",
    description="API инженерного веб-приложения для расчёта стоимости 3D-печати",
)

cors_origins = settings.cors_origins_list
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials="*" not in cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Model-Format"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """Возвращает ошибки валидации в едином формате с понятным сообщением на русском."""
    errors = []
    for err in exc.errors():
        loc = " -> ".join(str(part) for part in err.get("loc", []) if part != "body")
        msg = err.get("msg", "Некорректное значение")
        if msg.startswith("Value error, "):
            msg = msg.removeprefix("Value error, ")
        errors.append({"field": loc or "request", "message": msg})

    summary = errors[0]["message"] if errors else "Ошибка валидации входных данных."
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "detail": summary,
            "errors": errors,
        },
    )


app.include_router(api_v1_router)


@app.get("/health", tags=["Служебные"])
async def health() -> dict[str, str]:
    """Базовая проверка доступности сервиса."""
    return {"status": "ok"}


@app.get("/api/v1/health", tags=["Служебные"])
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
