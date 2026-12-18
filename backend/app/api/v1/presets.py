from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import forbid_demo_mutation, get_current_user
from app.core.database import get_db
from app.models.filament import FilamentPreset
from app.models.printer import PrinterPreset
from app.models.user import User
from app.schemas.presets import (
    FilamentPresetCreate,
    FilamentPresetResponse,
    FilamentPresetUpdate,
    PrinterPresetCreate,
    PrinterPresetResponse,
    PrinterPresetUpdate,
    SeedDefaultPresetsResponse,
)
from app.services.seed import seed_default_presets_for_user

router = APIRouter(prefix="/presets", tags=["Пресеты оборудования и материалов"])


@router.post(
    "/seed-defaults",
    response_model=SeedDefaultPresetsResponse,
    summary="Загрузить стартовый набор пресетов принтеров и филаментов",
)
async def seed_default_presets(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> SeedDefaultPresetsResponse:
    printers_added, filaments_added = await seed_default_presets_for_user(db, current_user.id)
    await db.commit()
    return SeedDefaultPresetsResponse(
        printers_added=printers_added,
        filaments_added=filaments_added,
    )


# --- Принтеры ---


@router.get(
    "/printers",
    response_model=list[PrinterPresetResponse],
    summary="Список пресетов принтеров пользователя",
)
async def list_printers(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[PrinterPresetResponse]:
    result = await db.execute(
        select(PrinterPreset)
        .where(PrinterPreset.user_id == current_user.id)
        .order_by(PrinterPreset.is_default.desc(), PrinterPreset.name.asc())
    )
    printers = result.scalars().all()
    return [PrinterPresetResponse.model_validate(item) for item in printers]


@router.post(
    "/printers",
    response_model=PrinterPresetResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Создать пресет принтера",
)
async def create_printer(
    payload: PrinterPresetCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PrinterPresetResponse:
    if payload.is_default:
        await db.execute(
            update(PrinterPreset)
            .where(PrinterPreset.user_id == current_user.id)
            .values(is_default=False)
        )

    printer = PrinterPreset(
        user_id=current_user.id,
        **payload.model_dump(),
    )
    db.add(printer)
    await db.commit()
    await db.refresh(printer)
    return PrinterPresetResponse.model_validate(printer)


@router.get(
    "/printers/{printer_id}",
    response_model=PrinterPresetResponse,
    summary="Получить пресет принтера по ID",
)
async def get_printer(
    printer_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PrinterPresetResponse:
    result = await db.execute(
        select(PrinterPreset).where(
            PrinterPreset.id == printer_id,
            PrinterPreset.user_id == current_user.id,
        )
    )
    printer = result.scalar_one_or_none()
    if printer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет принтера не найден.",
        )
    return PrinterPresetResponse.model_validate(printer)


@router.patch(
    "/printers/{printer_id}",
    response_model=PrinterPresetResponse,
    summary="Обновить пресет принтера",
)
@router.put(
    "/printers/{printer_id}",
    response_model=PrinterPresetResponse,
    summary="Обновить пресет принтера (PUT)",
)
async def update_printer(
    printer_id: UUID,
    payload: PrinterPresetUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PrinterPresetResponse:
    forbid_demo_mutation(current_user)

    result = await db.execute(
        select(PrinterPreset).where(
            PrinterPreset.id == printer_id,
            PrinterPreset.user_id == current_user.id,
        )
    )
    printer = result.scalar_one_or_none()
    if printer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет принтера не найден.",
        )

    update_data = payload.model_dump(exclude_unset=True)
    if update_data.get("is_default") is True:
        await db.execute(
            update(PrinterPreset)
            .where(
                PrinterPreset.user_id == current_user.id,
                PrinterPreset.id != printer_id,
            )
            .values(is_default=False)
        )

    for field, value in update_data.items():
        setattr(printer, field, value)

    await db.commit()
    await db.refresh(printer)
    return PrinterPresetResponse.model_validate(printer)


@router.delete(
    "/printers/{printer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить пресет принтера",
)
async def delete_printer(
    printer_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    forbid_demo_mutation(current_user)

    result = await db.execute(
        select(PrinterPreset).where(
            PrinterPreset.id == printer_id,
            PrinterPreset.user_id == current_user.id,
        )
    )
    printer = result.scalar_one_or_none()
    if printer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет принтера не найден.",
        )

    await db.delete(printer)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- Филаменты ---


@router.get(
    "/filaments",
    response_model=list[FilamentPresetResponse],
    summary="Список пресетов филаментов пользователя",
)
async def list_filaments(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[FilamentPresetResponse]:
    result = await db.execute(
        select(FilamentPreset)
        .where(FilamentPreset.user_id == current_user.id)
        .order_by(FilamentPreset.is_default.desc(), FilamentPreset.name.asc())
    )
    filaments = result.scalars().all()
    return [FilamentPresetResponse.model_validate(item) for item in filaments]


@router.post(
    "/filaments",
    response_model=FilamentPresetResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Создать пресет филамента",
)
async def create_filament(
    payload: FilamentPresetCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FilamentPresetResponse:
    if payload.is_default:
        await db.execute(
            update(FilamentPreset)
            .where(FilamentPreset.user_id == current_user.id)
            .values(is_default=False)
        )

    filament = FilamentPreset(
        user_id=current_user.id,
        **payload.model_dump(),
    )
    db.add(filament)
    await db.commit()
    await db.refresh(filament)
    return FilamentPresetResponse.model_validate(filament)


@router.get(
    "/filaments/{filament_id}",
    response_model=FilamentPresetResponse,
    summary="Получить пресет филамента по ID",
)
async def get_filament(
    filament_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FilamentPresetResponse:
    result = await db.execute(
        select(FilamentPreset).where(
            FilamentPreset.id == filament_id,
            FilamentPreset.user_id == current_user.id,
        )
    )
    filament = result.scalar_one_or_none()
    if filament is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет филамента не найден.",
        )
    return FilamentPresetResponse.model_validate(filament)


@router.patch(
    "/filaments/{filament_id}",
    response_model=FilamentPresetResponse,
    summary="Обновить пресет филамента",
)
@router.put(
    "/filaments/{filament_id}",
    response_model=FilamentPresetResponse,
    summary="Обновить пресет филамента (PUT)",
)
async def update_filament(
    filament_id: UUID,
    payload: FilamentPresetUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> FilamentPresetResponse:
    forbid_demo_mutation(current_user)

    result = await db.execute(
        select(FilamentPreset).where(
            FilamentPreset.id == filament_id,
            FilamentPreset.user_id == current_user.id,
        )
    )
    filament = result.scalar_one_or_none()
    if filament is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет филамента не найден.",
        )

    update_data = payload.model_dump(exclude_unset=True)
    if update_data.get("is_default") is True:
        await db.execute(
            update(FilamentPreset)
            .where(
                FilamentPreset.user_id == current_user.id,
                FilamentPreset.id != filament_id,
            )
            .values(is_default=False)
        )

    for field, value in update_data.items():
        setattr(filament, field, value)

    await db.commit()
    await db.refresh(filament)
    return FilamentPresetResponse.model_validate(filament)


@router.delete(
    "/filaments/{filament_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Удалить пресет филамента",
)
async def delete_filament(
    filament_id: UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Response:
    forbid_demo_mutation(current_user)

    result = await db.execute(
        select(FilamentPreset).where(
            FilamentPreset.id == filament_id,
            FilamentPreset.user_id == current_user.id,
        )
    )
    filament = result.scalar_one_or_none()
    if filament is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Пресет филамента не найден.",
        )

    await db.delete(filament)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
