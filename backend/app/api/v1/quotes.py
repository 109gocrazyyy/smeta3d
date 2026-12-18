from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.filament import FilamentPreset
from app.models.order import Order
from app.models.printer import PrinterPreset
from app.models.user import User
from app.schemas.quotes import (
    PublicQuoteResponse,
    QuoteCalculateRequest,
    QuoteCalculateResponse,
)
from app.services.pricing import PricingInput, calculate_quote

router = APIRouter(prefix="/quotes", tags=["Расчёт и публичные сметы"])


@router.post(
    "/calculate",
    response_model=QuoteCalculateResponse,
    summary="Чистый предрасчёт стоимости печати без сохранения в БД",
)
async def calculate_quote_endpoint(
    payload: QuoteCalculateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> QuoteCalculateResponse:
    printer_result = await db.execute(
        select(PrinterPreset).where(
            PrinterPreset.id == payload.printer_id,
            PrinterPreset.user_id == current_user.id,
        )
    )
    printer = printer_result.scalar_one_or_none()
    if printer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Выбранный пресет принтера не найден.",
        )

    filament_result = await db.execute(
        select(FilamentPreset).where(
            FilamentPreset.id == payload.filament_id,
            FilamentPreset.user_id == current_user.id,
        )
    )
    filament = filament_result.scalar_one_or_none()
    if filament is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Выбранный пресет филамента не найден.",
        )

    electricity_rate = (
        payload.electricity_rate
        if payload.electricity_rate is not None
        else current_user.default_electricity_rate
    )
    labor_rate = (
        payload.labor_rate
        if payload.labor_rate is not None
        else current_user.default_labor_rate
    )

    try:
        result = calculate_quote(
            params=PricingInput(
                volume_cm3=payload.volume_cm3,
                manual_weight_g=payload.manual_weight_g,
                infill_percent=payload.infill_percent,
                print_hours=payload.print_hours,
                quantity=payload.quantity,
                defect_rate_percent=payload.defect_rate_percent,
                labor_hours=payload.labor_hours,
                markup_percent=payload.markup_percent,
                electricity_rate=electricity_rate,
                labor_rate=labor_rate,
                overhang_percent=payload.overhang_percent,
                include_supports=payload.include_supports,
            ),
            printer=printer,
            filament=filament,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return QuoteCalculateResponse(
        weight_per_unit_g=result.weight_per_unit_g,
        total_weight_g=result.total_weight_g,
        weight_source=result.weight_source,
        total_print_hours=result.total_print_hours,
        supports_weight_g=result.supports_weight_g,
        material_cost=result.material_cost,
        supports_cost=result.supports_cost,
        electricity_cost=result.electricity_cost,
        depreciation_cost=result.depreciation_cost,
        labor_cost=result.labor_cost,
        base_cost=result.base_cost,
        defect_reserve_cost=result.defect_reserve_cost,
        cost_price=result.cost_price,
        total_price=result.total_price,
        profit=result.profit,
        margin_percent=result.margin_percent,
        unit_price=result.unit_price,
        unit_cost_price=result.unit_cost_price,
        calculation_snapshot=result.calculation_snapshot,
    )


@router.get(
    "/public/{slug}",
    response_model=PublicQuoteResponse,
    summary="Публичная смета заказа без авторизации (/q/{slug})",
)
async def get_public_quote(
    slug: str,
    db: AsyncSession = Depends(get_db),
) -> PublicQuoteResponse:
    cleaned_slug = slug.strip()
    result = await db.execute(
        select(Order)
        .options(joinedload(Order.user))
        .where(Order.public_slug == cleaned_slug)
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Смета по указанной ссылке не найдена.",
        )

    studio_name = order.user.studio_name if order.user is not None else "Студия 3D-печати"
    return PublicQuoteResponse(
        public_slug=order.public_slug,
        studio_name=studio_name,
        client_name=order.client_name,
        model_filename=order.model_filename,
        status=order.status,
        total_price=order.total_price,
        notes=order.notes,
        created_at=order.created_at,
        calculation_snapshot=order.calculation_snapshot,
    )
