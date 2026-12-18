import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import async_session_factory, engine
from app.core.security import hash_password
from app.models.filament import FilamentPreset, MaterialType
from app.models.order import Order, OrderStatus
from app.models.printer import PrinterPreset
from app.models.user import User
from app.services.pricing import PricingInput, calculate_quote

DEMO_EMAIL = "demo@smeta3d.ru"
DEMO_PASSWORD = "demo1234"
DEMO_STUDIO_NAME = "Студия 3D-печати «Прототип»"

PRINTER_SEEDS = [
    {
        "name": "Bambu Lab P2S",
        "power_watts": 350,
        "purchase_price": 95000.0,
        "lifespan_hours": 4500,
        "nozzle_diameter": 0.4,
        "build_x": 256.0,
        "build_y": 256.0,
        "build_z": 256.0,
        "is_default": True,
    },
    {
        "name": "Bambu Lab A1",
        "power_watts": 280,
        "purchase_price": 48000.0,
        "lifespan_hours": 3500,
        "nozzle_diameter": 0.4,
        "build_x": 256.0,
        "build_y": 256.0,
        "build_z": 256.0,
        "is_default": False,
    },
    {
        "name": "Prusa MK4S",
        "power_watts": 250,
        "purchase_price": 115000.0,
        "lifespan_hours": 6000,
        "nozzle_diameter": 0.4,
        "build_x": 250.0,
        "build_y": 210.0,
        "build_z": 220.0,
        "is_default": False,
    },
    {
        "name": "Creality K1C",
        "power_watts": 320,
        "purchase_price": 58000.0,
        "lifespan_hours": 3500,
        "nozzle_diameter": 0.4,
        "build_x": 220.0,
        "build_y": 220.0,
        "build_z": 250.0,
        "is_default": False,
    },
]

FILAMENT_SEEDS = [
    {
        "name": "BestFilament PLA Графит",
        "material_type": MaterialType.PLA,
        "density_g_cm3": 1.24,
        "price_per_kg": 1650.0,
        "color_hex": "#374151",
        "is_default": True,
    },
    {
        "name": "REC PETG Синий",
        "material_type": MaterialType.PETG,
        "density_g_cm3": 1.27,
        "price_per_kg": 1950.0,
        "color_hex": "#3B82F6",
        "is_default": False,
    },
    {
        "name": "FDPlast ABS Чёрный",
        "material_type": MaterialType.ABS,
        "density_g_cm3": 1.04,
        "price_per_kg": 1550.0,
        "color_hex": "#18181B",
        "is_default": False,
    },
    {
        "name": "eSUN TPU 95A Оранжевый",
        "material_type": MaterialType.TPU,
        "density_g_cm3": 1.21,
        "price_per_kg": 3200.0,
        "color_hex": "#F59E0B",
        "is_default": False,
    },
    {
        "name": "Bambu ASA Серый",
        "material_type": MaterialType.ASA,
        "density_g_cm3": 1.07,
        "price_per_kg": 3400.0,
        "color_hex": "#94A3B8",
        "is_default": False,
    },
]

# Допустимые ID встроенных моделей — ровно как в frontend/src/lib/sampleModels.ts (SampleModelId).
SAMPLE_MODEL_IDS = ("bracket", "enclosure", "gear", "shroud")

ORDER_SEEDS = [
    {
        "public_slug": "sm3d01corp",
        "model_preset_id": "enclosure",
        "client_name": "ООО «ТехноПрибор»",
        "client_contact": "+7 (999) 412-33-10 / zakup@tehnopribor.ru",
        "model_filename": "enclosure_controller_v4.stl",
        "status": OrderStatus.DELIVERED,
        "printer_name": "Bambu Lab P2S",
        "filament_name": "REC PETG Синий",
        "days_ago": 9,
        "notes": "Корпуса контроллеров с латунными втулками M3, партия 12 шт. Сдано в срок.",
        "params": {
            "volume_cm3": 78.4,
            "infill_percent": 30.0,
            "print_hours": 2.4,
            "quantity": 12,
            "defect_rate_percent": 5.0,
            "labor_hours": 1.5,
            "markup_percent": 85.0,
        },
    },
    {
        "public_slug": "sm3d02gear",
        "model_preset_id": "gear",
        "client_name": "Алексей Морозов",
        "client_contact": "@a_morozov_cnc",
        "model_filename": "planetary_gearbox_housing.3mf",
        "status": OrderStatus.DONE,
        "printer_name": "Prusa MK4S",
        "filament_name": "FDPlast ABS Чёрный",
        "days_ago": 6,
        "notes": "Корпус редуктора, печать в термокамере, контроль допусков посадочных мест подшипников.",
        "params": {
            "volume_cm3": 142.0,
            "infill_percent": 45.0,
            "print_hours": 5.5,
            "quantity": 2,
            "defect_rate_percent": 8.0,
            "labor_hours": 0.75,
            "markup_percent": 70.0,
        },
    },
    {
        "public_slug": "sm3d03dmp4",
        "model_preset_id": "shroud",
        "client_name": "ДронЛаб Инжиниринг",
        "client_contact": "orders@dronelab.ru",
        "model_filename": "fpv_camera_bumper_tpu.stl",
        "status": OrderStatus.PRINTING,
        "printer_name": "Bambu Lab A1",
        "filament_name": "eSUN TPU 95A Оранжевый",
        "days_ago": 2,
        "notes": "Демпферные бамперы для камер, скорость снижена для чистоты поверхности.",
        "params": {
            "manual_weight_g": 28.5,
            "infill_percent": 25.0,
            "print_hours": 1.35,
            "quantity": 20,
            "defect_rate_percent": 7.0,
            "labor_hours": 1.0,
            "markup_percent": 90.0,
        },
    },
    {
        "public_slug": "sm3d04arch",
        "model_preset_id": "enclosure",
        "client_name": "АрхБюро «Линия»",
        "client_contact": "+7 (495) 802-19-44",
        "model_filename": "residential_quarter_maquette.3mf",
        "status": OrderStatus.PRINTING,
        "printer_name": "Bambu Lab P2S",
        "filament_name": "BestFilament PLA Графит",
        "days_ago": 1,
        "notes": "Архитектурный макет квартала 1:500, слой 0.12 мм, постобработка стыков.",
        "params": {
            "volume_cm3": 420.0,
            "infill_percent": 15.0,
            "print_hours": 14.5,
            "quantity": 1,
            "defect_rate_percent": 5.0,
            "labor_hours": 2.0,
            "markup_percent": 110.0,
        },
    },
    {
        "public_slug": "sm3d05auto",
        "model_preset_id": "bracket",
        "client_name": "Сергей Волков",
        "client_contact": "+7 (916) 231-78-90",
        "model_filename": "mirror_mount_bracket_asa.stl",
        "status": OrderStatus.NEW,
        "printer_name": "Creality K1C",
        "filament_name": "Bambu ASA Серый",
        "days_ago": 0,
        "notes": "Уличный кронштейн зеркала (устойчивость к УФ), требуется согласование сметы клиентом.",
        "params": {
            "volume_cm3": 54.6,
            "infill_percent": 60.0,
            "print_hours": 2.8,
            "quantity": 4,
            "defect_rate_percent": 10.0,
            "labor_hours": 0.5,
            "markup_percent": 75.0,
        },
    },
    {
        "public_slug": "sm3d06cncl",
        "model_preset_id": "bracket",
        "client_name": "ИП Соколов Д.А.",
        "client_contact": "sokolov.design@yandex.ru",
        "model_filename": "promo_stand_holder.stl",
        "status": OrderStatus.CANCELLED,
        "printer_name": "Bambu Lab A1",
        "filament_name": "BestFilament PLA Графит",
        "days_ago": 12,
        "notes": "Заказ отменён клиентом до запуска в печать (изменили габариты стенда).",
        "params": {
            "volume_cm3": 95.0,
            "infill_percent": 20.0,
            "print_hours": 3.2,
            "quantity": 10,
            "defect_rate_percent": 5.0,
            "labor_hours": 0.5,
            "markup_percent": 60.0,
        },
    },
]

assert all(item["model_preset_id"] in SAMPLE_MODEL_IDS for item in ORDER_SEEDS)


async def seed_default_presets_for_user(
    db: AsyncSession,
    user_id: UUID,
) -> tuple[int, int]:
    """Идемпотентно добавляет стартовый набор принтеров и филаментов для пользователя.

    Проверяет существующие записи по имени (`user_id` + `name`), чтобы не плодить дубликаты,
    и сохраняет текущий флаг `is_default`, если пресет по умолчанию уже выбран.
    Выполняет `flush()`, оставляя `commit()` на вызывающей стороне.
    """
    existing_printers_res = await db.execute(
        select(PrinterPreset).where(PrinterPreset.user_id == user_id)
    )
    existing_printers = existing_printers_res.scalars().all()
    existing_printer_names = {printer.name for printer in existing_printers}
    has_default_printer = any(printer.is_default for printer in existing_printers)

    printers_added = 0
    for item in PRINTER_SEEDS:
        if item["name"] not in existing_printer_names:
            is_default = bool(item["is_default"]) and not has_default_printer
            printer = PrinterPreset(
                user_id=user_id,
                **{**item, "is_default": is_default},
            )
            db.add(printer)
            existing_printer_names.add(str(item["name"]))
            if is_default:
                has_default_printer = True
            printers_added += 1

    existing_filaments_res = await db.execute(
        select(FilamentPreset).where(FilamentPreset.user_id == user_id)
    )
    existing_filaments = existing_filaments_res.scalars().all()
    existing_filament_names = {filament.name for filament in existing_filaments}
    has_default_filament = any(filament.is_default for filament in existing_filaments)

    filaments_added = 0
    for item in FILAMENT_SEEDS:
        if item["name"] not in existing_filament_names:
            is_default = bool(item["is_default"]) and not has_default_filament
            filament = FilamentPreset(
                user_id=user_id,
                **{**item, "is_default": is_default},
            )
            db.add(filament)
            existing_filament_names.add(str(item["name"]))
            if is_default:
                has_default_filament = True
            filaments_added += 1

    if printers_added or filaments_added:
        await db.flush()

    return printers_added, filaments_added


async def seed_demo_data(db: AsyncSession) -> User:
    """Идемпотентно создаёт демо-пользователя, 4 принтера, 5 филаментов и 6 заказов."""
    result = await db.execute(select(User).where(User.email == DEMO_EMAIL))
    user = result.scalar_one_or_none()

    if user is None:
        user = User(
            email=DEMO_EMAIL,
            password_hash=hash_password(DEMO_PASSWORD),
            studio_name=DEMO_STUDIO_NAME,
            default_electricity_rate=6.5,
            default_labor_rate=500.0,
        )
        db.add(user)
        await db.flush()

    # 1–2. Базовые пресеты принтеров и филаментов (идемпотентно по user_id + name)
    await seed_default_presets_for_user(db, user.id)

    existing_printers_res = await db.execute(
        select(PrinterPreset).where(PrinterPreset.user_id == user.id)
    )
    printers_by_name: dict[str, PrinterPreset] = {
        printer.name: printer for printer in existing_printers_res.scalars().all()
    }

    existing_filaments_res = await db.execute(
        select(FilamentPreset).where(FilamentPreset.user_id == user.id)
    )
    filaments_by_name: dict[str, FilamentPreset] = {
        filament.name: filament for filament in existing_filaments_res.scalars().all()
    }

    # 3. Тестовые заказы (проверка по уникальному public_slug)
    existing_orders_res = await db.execute(
        select(Order).where(Order.user_id == user.id)
    )
    existing_orders = {order.public_slug: order for order in existing_orders_res.scalars().all()}
    existing_slugs = set(existing_orders)

    now = datetime.now(UTC)
    for item in ORDER_SEEDS:
        if item["public_slug"] in existing_slugs:
            # Бэкфилл: демо-заказам из прошлых версий сида проставляем встроенную 3D-модель
            # (ID из frontend/src/lib/sampleModels.ts), если у них ещё нет ни пресета, ни blob.
            existing = existing_orders[item["public_slug"]]
            if existing.model_preset_id is None and not existing.has_3d_model:
                existing.model_preset_id = item["model_preset_id"]
            continue

        printer = printers_by_name[item["printer_name"]]
        filament = filaments_by_name[item["filament_name"]]
        raw_params = item["params"]

        pricing = calculate_quote(
            params=PricingInput(
                volume_cm3=raw_params.get("volume_cm3"),
                manual_weight_g=raw_params.get("manual_weight_g"),
                infill_percent=raw_params["infill_percent"],
                print_hours=raw_params["print_hours"],
                quantity=raw_params["quantity"],
                defect_rate_percent=raw_params["defect_rate_percent"],
                labor_hours=raw_params["labor_hours"],
                markup_percent=raw_params["markup_percent"],
                electricity_rate=user.default_electricity_rate,
                labor_rate=user.default_labor_rate,
            ),
            printer=printer,
            filament=filament,
        )

        created_at = now - timedelta(days=int(item["days_ago"]))
        order = Order(
            user_id=user.id,
            public_slug=item["public_slug"],
            client_name=item["client_name"],
            client_contact=item["client_contact"],
            model_filename=item["model_filename"],
            status=item["status"],
            total_price=pricing.total_price,
            cost_price=pricing.cost_price,
            profit=pricing.profit,
            calculation_snapshot=pricing.calculation_snapshot,
            notes=item["notes"],
            model_preset_id=item["model_preset_id"],
            created_at=created_at,
            updated_at=created_at,
        )
        db.add(order)

    await db.commit()
    await db.refresh(user)
    return user


async def main() -> None:
    if async_session_factory is None:
        raise RuntimeError("DATABASE_URL не настроен. Проверьте файл .env в корне проекта.")

    async with async_session_factory() as session:
        user = await seed_demo_data(session)

        printers_count = len(
            (
                await session.execute(
                    select(PrinterPreset.id).where(PrinterPreset.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
        filaments_count = len(
            (
                await session.execute(
                    select(FilamentPreset.id).where(FilamentPreset.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
        orders_count = len(
            (
                await session.execute(
                    select(Order.id).where(Order.user_id == user.id)
                )
            )
            .scalars()
            .all()
        )
        print(
            f"Сид выполнен успешно: {user.email} | "
            f"принтеров: {printers_count}, филаментов: {filaments_count}, заказов: {orders_count}"
        )

    if engine is not None:
        await engine.dispose()


if __name__ == "__main__":
    asyncio.run(main())
