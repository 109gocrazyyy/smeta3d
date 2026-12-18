from dataclasses import dataclass
from typing import Any

from app.models.filament import FilamentPreset
from app.models.printer import PrinterPreset


@dataclass(frozen=True, slots=True)
class PricingInput:
    """Входные параметры инженерного расчёта стоимости 3D-печати."""

    print_hours: float
    infill_percent: float = 20.0
    quantity: int = 1
    volume_cm3: float | None = None
    manual_weight_g: float | None = None
    defect_rate_percent: float = 5.0
    labor_hours: float = 0.0
    markup_percent: float = 50.0
    electricity_rate: float = 6.5
    labor_rate: float = 500.0
    overhang_percent: float = 0.0
    include_supports: bool = True


@dataclass(frozen=True, slots=True)
class PricingResult:
    """Результат инженерного расчёта с полной разбивкой и неизменяемым снимком."""

    weight_per_unit_g: float
    total_weight_g: float
    weight_source: str
    total_print_hours: float
    supports_weight_g: float

    material_cost: float
    supports_cost: float
    electricity_cost: float
    depreciation_cost: float
    labor_cost: float
    base_cost: float
    defect_reserve_cost: float

    cost_price: float
    total_price: float
    profit: float
    margin_percent: float
    unit_price: float
    unit_cost_price: float

    calculation_snapshot: dict[str, Any]


def estimate_weight_from_volume(
    volume_cm3: float,
    density_g_cm3: float,
    infill_percent: float,
) -> float:
    """Оценивает эффективный вес детали (г) по объёму меша, плотности и заполнению."""
    effective_fill_factor = 0.25 + 0.75 * (infill_percent / 100.0)
    return volume_cm3 * density_g_cm3 * effective_fill_factor


def calculate_quote(
    params: PricingInput,
    printer: PrinterPreset,
    filament: FilamentPreset,
) -> PricingResult:
    """Выполняет полный расчёт себестоимости, цены, прибыли и формирует снимок расчёта."""
    if params.manual_weight_g is None and params.volume_cm3 is None:
        raise ValueError("Необходимо указать объём модели (см³) или ручной вес (г).")

    if params.manual_weight_g is not None:
        if params.manual_weight_g <= 0:
            raise ValueError("Ручной вес должен быть больше 0 г.")
        raw_weight_per_unit = float(params.manual_weight_g)
        weight_source = "manual"
    else:
        assert params.volume_cm3 is not None
        if params.volume_cm3 <= 0:
            raise ValueError("Объём модели должен быть больше 0 см³.")
        raw_weight_per_unit = estimate_weight_from_volume(
            volume_cm3=float(params.volume_cm3),
            density_g_cm3=float(filament.density_g_cm3),
            infill_percent=float(params.infill_percent),
        )
        weight_source = "volume_estimate"

    if params.infill_percent < 5 or params.infill_percent > 100:
        raise ValueError("Процент заполнения должен быть в диапазоне от 5% до 100%.")
    if params.print_hours <= 0:
        raise ValueError("Время печати должно быть больше 0 часов.")
    if params.quantity < 1:
        raise ValueError("Количество копий должно быть не меньше 1.")
    if printer.lifespan_hours <= 0:
        raise ValueError("Ресурс принтера должен быть больше 0 часов.")
    if params.overhang_percent < 0 or params.overhang_percent > 100:
        raise ValueError("Процент нависаний должен быть в диапазоне от 0% до 100%.")

    weight_per_unit_g = round(raw_weight_per_unit, 2)
    base_weight_g = raw_weight_per_unit * params.quantity
    total_weight_g = round(base_weight_g, 2)
    total_print_hours = round(params.print_hours * params.quantity, 2)

    material_cost = round((total_weight_g / 1000.0) * float(filament.price_per_kg), 2)
    if params.include_supports and params.overhang_percent > 5.0:
        raw_supports_weight_g = min(
            base_weight_g * (float(params.overhang_percent) / 100.0) * 0.4,
            base_weight_g * 0.45,
        )
        supports_weight_g = round(raw_supports_weight_g, 2)
        supports_cost = round((supports_weight_g / 1000.0) * float(filament.price_per_kg), 2)
    else:
        supports_weight_g = 0.0
        supports_cost = 0.0

    electricity_cost = round(
        (float(printer.power_watts) / 1000.0) * total_print_hours * float(params.electricity_rate),
        2,
    )
    depreciation_cost = round(
        (float(printer.purchase_price) / float(printer.lifespan_hours)) * total_print_hours,
        2,
    )
    labor_cost = round(float(params.labor_hours) * float(params.labor_rate), 2)

    base_cost = round(
        material_cost + supports_cost + electricity_cost + depreciation_cost + labor_cost,
        2,
    )
    defect_reserve_cost = round(base_cost * (float(params.defect_rate_percent) / 100.0), 2)
    cost_price = round(base_cost + defect_reserve_cost, 2)

    total_price = round(cost_price * (1.0 + float(params.markup_percent) / 100.0), 2)
    profit = round(total_price - cost_price, 2)
    margin_percent = round((profit / total_price) * 100.0, 2) if total_price > 0 else 0.0
    unit_price = round(total_price / params.quantity, 2)
    unit_cost_price = round(cost_price / params.quantity, 2)

    material_type_value = (
        filament.material_type.value
        if hasattr(filament.material_type, "value")
        else str(filament.material_type)
    )

    snapshot: dict[str, Any] = {
        "inputs": {
            "volume_cm3": params.volume_cm3,
            "manual_weight_g": params.manual_weight_g,
            "infill_percent": params.infill_percent,
            "print_hours": params.print_hours,
            "quantity": params.quantity,
            "defect_rate_percent": params.defect_rate_percent,
            "labor_hours": params.labor_hours,
            "markup_percent": params.markup_percent,
            "electricity_rate": params.electricity_rate,
            "labor_rate": params.labor_rate,
            "overhang_percent": params.overhang_percent,
            "include_supports": params.include_supports,
        },
        "printer": {
            "id": str(printer.id),
            "name": printer.name,
            "power_watts": printer.power_watts,
            "purchase_price": printer.purchase_price,
            "lifespan_hours": printer.lifespan_hours,
            "nozzle_diameter": printer.nozzle_diameter,
            "build_x": printer.build_x,
            "build_y": printer.build_y,
            "build_z": printer.build_z,
        },
        "filament": {
            "id": str(filament.id),
            "name": filament.name,
            "material_type": material_type_value,
            "density_g_cm3": filament.density_g_cm3,
            "price_per_kg": filament.price_per_kg,
            "color_hex": filament.color_hex,
        },
        "metrics": {
            "weight_per_unit_g": weight_per_unit_g,
            "total_weight_g": total_weight_g,
            "supports_weight_g": supports_weight_g,
            "weight_source": weight_source,
            "total_print_hours": total_print_hours,
        },
        "breakdown": {
            "material_cost": material_cost,
            "supports_cost": supports_cost,
            "electricity_cost": electricity_cost,
            "depreciation_cost": depreciation_cost,
            "labor_cost": labor_cost,
            "base_cost": base_cost,
            "defect_reserve_cost": defect_reserve_cost,
        },
        "totals": {
            "cost_price": cost_price,
            "total_price": total_price,
            "profit": profit,
            "margin_percent": margin_percent,
            "unit_price": unit_price,
            "unit_cost_price": unit_cost_price,
        },
    }

    return PricingResult(
        weight_per_unit_g=weight_per_unit_g,
        total_weight_g=total_weight_g,
        weight_source=weight_source,
        total_print_hours=total_print_hours,
        supports_weight_g=supports_weight_g,
        material_cost=material_cost,
        supports_cost=supports_cost,
        electricity_cost=electricity_cost,
        depreciation_cost=depreciation_cost,
        labor_cost=labor_cost,
        base_cost=base_cost,
        defect_reserve_cost=defect_reserve_cost,
        cost_price=cost_price,
        total_price=total_price,
        profit=profit,
        margin_percent=margin_percent,
        unit_price=unit_price,
        unit_cost_price=unit_cost_price,
        calculation_snapshot=snapshot,
    )
