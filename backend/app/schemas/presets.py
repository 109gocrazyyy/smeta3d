import re
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.filament import MaterialType

HEX_COLOR_REGEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


class PrinterPresetCreate(BaseModel):
    """Создание пресета 3D-принтера."""

    name: str = Field(..., min_length=1, max_length=255)
    power_watts: int = Field(..., gt=0, le=20000)
    purchase_price: float = Field(..., ge=0, le=100_000_000)
    lifespan_hours: int = Field(default=4000, gt=0, le=200_000)
    nozzle_diameter: float = Field(default=0.4, gt=0.05, le=5.0)
    build_x: float = Field(..., gt=0, le=5000)
    build_y: float = Field(..., gt=0, le=5000)
    build_z: float = Field(..., gt=0, le=5000)
    is_default: bool = False

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название принтера не может быть пустым.")
        return cleaned


class PrinterPresetUpdate(BaseModel):
    """Обновление пресета 3D-принтера."""

    name: str | None = Field(default=None, min_length=1, max_length=255)
    power_watts: int | None = Field(default=None, gt=0, le=20000)
    purchase_price: float | None = Field(default=None, ge=0, le=100_000_000)
    lifespan_hours: int | None = Field(default=None, gt=0, le=200_000)
    nozzle_diameter: float | None = Field(default=None, gt=0.05, le=5.0)
    build_x: float | None = Field(default=None, gt=0, le=5000)
    build_y: float | None = Field(default=None, gt=0, le=5000)
    build_z: float | None = Field(default=None, gt=0, le=5000)
    is_default: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название принтера не может быть пустым.")
        return cleaned


class PrinterPresetResponse(BaseModel):
    """Ответ с данными пресета 3D-принтера."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    power_watts: int
    purchase_price: float
    lifespan_hours: int
    nozzle_diameter: float
    build_x: float
    build_y: float
    build_z: float
    is_default: bool


class FilamentPresetCreate(BaseModel):
    """Создание пресета филамента."""

    name: str = Field(..., min_length=1, max_length=255)
    material_type: MaterialType
    density_g_cm3: float = Field(..., gt=0.1, le=20.0)
    price_per_kg: float = Field(..., ge=0, le=1_000_000)
    color_hex: str = Field(default="#3B82F6", max_length=7)
    is_default: bool = False

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название филамента не может быть пустым.")
        return cleaned

    @field_validator("color_hex")
    @classmethod
    def validate_color_hex(cls, v: str) -> str:
        cleaned = v.strip().upper()
        if not HEX_COLOR_REGEX.match(cleaned):
            raise ValueError("Цвет должен быть указан в формате HEX, например #3B82F6.")
        return cleaned


class FilamentPresetUpdate(BaseModel):
    """Обновление пресета филамента."""

    name: str | None = Field(default=None, min_length=1, max_length=255)
    material_type: MaterialType | None = None
    density_g_cm3: float | None = Field(default=None, gt=0.1, le=20.0)
    price_per_kg: float | None = Field(default=None, ge=0, le=1_000_000)
    color_hex: str | None = Field(default=None, max_length=7)
    is_default: bool | None = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название филамента не может быть пустым.")
        return cleaned

    @field_validator("color_hex")
    @classmethod
    def validate_color_hex(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip().upper()
        if not HEX_COLOR_REGEX.match(cleaned):
            raise ValueError("Цвет должен быть указан в формате HEX, например #3B82F6.")
        return cleaned


class FilamentPresetResponse(BaseModel):
    """Ответ с данными пресета филамента."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    name: str
    material_type: MaterialType
    density_g_cm3: float
    price_per_kg: float
    color_hex: str
    is_default: bool


class SeedDefaultPresetsResponse(BaseModel):
    """Результат загрузки стартового набора пресетов."""

    printers_added: int
    filaments_added: int
