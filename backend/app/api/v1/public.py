from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.filament import FilamentPreset
from app.models.order import Order, OrderStatus
from app.models.printer import PrinterPreset

router = APIRouter(prefix="/public", tags=["Публичная статистика"])


class PublicStatsResponse(BaseModel):
    """Публичная агрегированная статистика системы для главной страницы."""

    total_orders: int
    total_printers: int
    total_filaments: int
    sample_quote_slug: str | None = None


@router.get(
    "/stats",
    response_model=PublicStatsResponse,
    summary="Публичная статистика базы данных без авторизации",
)
async def get_public_stats(
    db: AsyncSession = Depends(get_db),
) -> PublicStatsResponse:
    total_orders = (await db.execute(select(func.count(Order.id)))).scalar_one()
    total_printers = (await db.execute(select(func.count(PrinterPreset.id)))).scalar_one()
    total_filaments = (await db.execute(select(func.count(FilamentPreset.id)))).scalar_one()

    sample_slug_res = await db.execute(
        select(Order.public_slug)
        .where(Order.status != OrderStatus.CANCELLED)
        .order_by(Order.created_at.desc())
        .limit(1)
    )
    sample_quote_slug = sample_slug_res.scalar_one_or_none()

    if sample_quote_slug is None:
        fallback_res = await db.execute(
            select(Order.public_slug).order_by(Order.created_at.desc()).limit(1)
        )
        sample_quote_slug = fallback_res.scalar_one_or_none()

    return PublicStatsResponse(
        total_orders=int(total_orders or 0),
        total_printers=int(total_printers or 0),
        total_filaments=int(total_filaments or 0),
        sample_quote_slug=sample_quote_slug,
    )
