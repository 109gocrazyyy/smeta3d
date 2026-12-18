import gzip
import secrets
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import forbid_demo_mutation, get_current_user
from app.core.database import get_db
from app.models.filament import FilamentPreset
from app.models.order import Order, OrderStatus
from app.models.printer import PrinterPreset
from app.models.user import User
from app.schemas.orders import (
    OrderCreateRequest,
    OrderResponse,
    OrderStatusUpdateRequest,
    OrderUpdateRequest,
)
from app.services.pricing import PricingInput, calculate_quote

router = APIRouter(prefix="/orders", tags=["CRM заказов"])

SLUG_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"
SLUG_LENGTH = 10

MAX_MODEL_BYTES = 10 * 1024 * 1024
ALLOWED_MODEL_FORMATS = {".stl": "stl", ".3mf": "3mf"}


async def generate_unique_public_slug(db: AsyncSession) -> str:
    """Генерирует уникальный 10-символьный публичный идентификатор сметы."""
    for _ in range(20):
        candidate = "".join(secrets.choice(SLUG_ALPHABET) for _ in range(SLUG_LENGTH))
        existing = await db.execute(select(Order.id).where(Order.public_slug == candidate))
        if existing.scalar_one_or_none() is None:
            return candidate
    raise RuntimeError("Не удалось сгенерировать уникальный публичный код сметы.")


@router.post(
    "",
    response_model=OrderResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Создать заказ с автоматической генерацией публичной ссылки и снимка расчёта",
)
async def create_order(
    payload: OrderCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    calc_req = payload.calculation

    printer_result = await db.execute(
        select(PrinterPreset).where(
            PrinterPreset.id == calc_req.printer_id,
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
            FilamentPreset.id == calc_req.filament_id,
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
        calc_req.electricity_rate
        if calc_req.electricity_rate is not None
        else current_user.default_electricity_rate
    )
    labor_rate = (
        calc_req.labor_rate
        if calc_req.labor_rate is not None
        else current_user.default_labor_rate
    )

    try:
        pricing = calculate_quote(
            params=PricingInput(
                volume_cm3=calc_req.volume_cm3,
                manual_weight_g=calc_req.manual_weight_g,
                infill_percent=calc_req.infill_percent,
                print_hours=calc_req.print_hours,
                quantity=calc_req.quantity,
                defect_rate_percent=calc_req.defect_rate_percent,
                labor_hours=calc_req.labor_hours,
                markup_percent=calc_req.markup_percent,
                electricity_rate=electricity_rate,
                labor_rate=labor_rate,
                overhang_percent=calc_req.overhang_percent,
                include_supports=calc_req.include_supports,
            ),
            printer=printer,
            filament=filament,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    public_slug = await generate_unique_public_slug(db)

    order = Order(
        user_id=current_user.id,
        public_slug=public_slug,
        client_name=payload.client_name,
        client_contact=payload.client_contact,
        model_filename=payload.model_filename,
        status=OrderStatus.NEW,
        total_price=pricing.total_price,
        cost_price=pricing.cost_price,
        profit=pricing.profit,
        calculation_snapshot=pricing.calculation_snapshot,
        notes=payload.notes,
        model_preset_id=payload.model_preset_id,
    )
    db.add(order)
    await db.commit()
    await db.refresh(order)
    return OrderResponse.model_validate(order)


@router.get(
    "",
    response_model=list[OrderResponse],
    summary="Список заказов пользователя с фильтрацией по статусу и поиском",
)
async def list_orders(
    status_filter: OrderStatus | None = Query(
        default=None,
        alias="status",
        description="Фильтр по статусу заказа",
    ),
    search: str | None = Query(
        default=None,
        max_length=255,
        description="Поиск по клиенту, контакту, имени файла модели или коду сметы",
    ),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[OrderResponse]:
    stmt = select(Order).where(Order.user_id == current_user.id)

    if status_filter is not None:
        stmt = stmt.where(Order.status == status_filter)

    if search is not None and search.strip():
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Order.client_name.ilike(pattern),
                Order.client_contact.ilike(pattern),
                Order.model_filename.ilike(pattern),
                Order.public_slug.ilike(pattern),
                Order.notes.ilike(pattern),
            )
        )

    stmt = stmt.order_by(Order.created_at.desc())
    result = await db.execute(stmt)
    orders = result.scalars().all()
    return [OrderResponse.model_validate(item) for item in orders]


@router.get(
    "/{order_id}",
    response_model=OrderResponse,
    summary="Получить детали заказа по ID",
)
async def get_order(
    order_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    result = await db.execute(
        select(Order).where(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заказ не найден.",
        )
    return OrderResponse.model_validate(order)


@router.patch(
    "/{order_id}",
    response_model=OrderResponse,
    summary="Обновить статус или заметки заказа (calculation_snapshot остаётся неизменяемым)",
)
async def update_order(
    order_id: UUID,
    payload: OrderUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    result = await db.execute(
        select(Order).where(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заказ не найден.",
        )

    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(order, field, value)

    await db.commit()
    await db.refresh(order)
    return OrderResponse.model_validate(order)


@router.patch(
    "/{order_id}/status",
    response_model=OrderResponse,
    summary="Быстрая смена статуса заказа",
)
async def update_order_status(
    order_id: UUID,
    payload: OrderStatusUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    result = await db.execute(
        select(Order).where(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заказ не найден.",
        )

    order.status = payload.status
    await db.commit()
    await db.refresh(order)
    return OrderResponse.model_validate(order)


@router.post(
    "/{order_id}/model",
    response_model=OrderResponse,
    summary="Прикрепить 3D-модель (.stl / .3mf, до 10 МБ) к заказу — хранится в PostgreSQL в gzip",
)
async def upload_order_model(
    order_id: UUID,
    file: UploadFile = File(..., description="Файл модели .stl или .3mf"),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderResponse:
    result = await db.execute(
        select(Order).where(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заказ не найден.",
        )

    filename = (file.filename or "").strip().lower()
    dot = filename.rfind(".")
    model_format = ALLOWED_MODEL_FORMATS.get(filename[dot:] if dot >= 0 else "")
    if model_format is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Неподдерживаемый формат. Допустимы файлы .stl и .3mf.",
        )

    # Читаем с запасом в 1 байт, чтобы отличить файл ровно 10 МБ от превышения лимита.
    raw = await file.read(MAX_MODEL_BYTES + 1)
    if len(raw) > MAX_MODEL_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Файл модели слишком большой (максимум 10 МБ).",
        )
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Файл модели пуст.",
        )
    if model_format == "3mf" and not raw.startswith(b"PK"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Файл не является корректным 3MF-архивом.",
        )

    order.model_blob_gz = await run_in_threadpool(gzip.compress, raw, 6)
    order.model_format = model_format
    # Загруженный файл заменяет встроенную демо-модель.
    order.model_preset_id = None
    await db.commit()
    await db.refresh(order)
    return OrderResponse.model_validate(order)


@router.delete(
    "/{order_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить заказ",
)
async def delete_order(
    order_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    forbid_demo_mutation(current_user)

    result = await db.execute(
        select(Order).where(
            Order.id == order_id,
            Order.user_id == current_user.id,
        )
    )
    order = result.scalar_one_or_none()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Заказ не найден.",
        )

    await db.delete(order)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
