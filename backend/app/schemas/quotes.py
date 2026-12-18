from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.order import OrderStatus


class QuoteCalculateRequest(BaseModel):
    """Запрос на предрасчёт стоимости 3D-печати."""

    printer_id: UUID = Field(..., description="Идентификатор пресета принтера")
    filament_id: UUID = Field(..., description="Идентификатор пресета филамента")
    volume_cm3: float | None = Field(
        default=None,
        gt=0,
        le=1_000_000,
        description="Объём модели в см³",
    )
    manual_weight_g: float | None = Field(
        default=None,
        gt=0,
        le=1_000_000,
        description="Ручной вес детали в граммах (переопределяет расчёт по объёму)",
    )
    infill_percent: float = Field(
        default=20.0,
        ge=5.0,
        le=100.0,
        description="Процент заполнения (5–100%)",
    )
    print_hours: float = Field(
        ...,
        gt=0,
        le=10_000,
        description="Время печати одной копии в часах",
    )
    quantity: int = Field(
        default=1,
        ge=1,
        le=10_000,
        description="Количество копий",
    )
    defect_rate_percent: float = Field(
        default=5.0,
        ge=0.0,
        le=100.0,
        description="Резерв на брак (%)",
    )
    labor_hours: float = Field(
        default=0.0,
        ge=0.0,
        le=1000.0,
        description="Время постобработки и подготовки (часы)",
    )
    markup_percent: float = Field(
        default=50.0,
        ge=0.0,
        le=1000.0,
        description="Наценка (%)",
    )
    electricity_rate: float | None = Field(
        default=None,
        ge=0.0,
        le=1000.0,
        description="Переопределение тарифа на электроэнергию (руб/кВт·ч)",
    )
    labor_rate: float | None = Field(
        default=None,
        ge=0.0,
        le=100_000.0,
        description="Переопределение ставки труда (руб/ч)",
    )
    overhang_percent: float = Field(
        default=0.0,
        ge=0.0,
        le=100.0,
        description="Процент площади критических нависаний (%)",
    )
    include_supports: bool = Field(
        default=True,
        description="Учитывать расход пластика на поддержки",
    )

    @model_validator(mode="after")
    def check_volume_or_weight(self) -> "QuoteCalculateRequest":
        if self.volume_cm3 is None and self.manual_weight_g is None:
            raise ValueError("Укажите объём модели (volume_cm3) или ручной вес (manual_weight_g).")
        return self


class QuoteCalculateResponse(BaseModel):
    """Результат инженерного расчёта стоимости 3D-печати."""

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


class PublicQuoteResponse(BaseModel):
    """Публичные данные сметы для клиента по ссылке /q/{slug}."""

    public_slug: str
    studio_name: str
    client_name: str
    model_filename: str
    status: OrderStatus
    total_price: float
    notes: str
    created_at: datetime
    calculation_snapshot: dict[str, Any]
    has_3d_model: bool = False
    model_preset_id: str | None = None
    model_format: str | None = None
    client_confirmed_at: datetime | None = None
    client_comment: str | None = None


class PublicQuoteConfirmRequest(BaseModel):
    """Подтверждение сметы клиентом (необязательный комментарий)."""

    client_comment: str | None = Field(default=None, max_length=2000)

    @field_validator("client_comment")
    @classmethod
    def clean_comment(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None
