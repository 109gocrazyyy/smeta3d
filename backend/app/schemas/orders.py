import re
from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.order import OrderStatus
from app.schemas.quotes import QuoteCalculateRequest


class OrderCreateRequest(BaseModel):
    """Запрос на создание заказа в CRM с автоматическим расчётом и снимком."""

    client_name: str = Field(..., min_length=1, max_length=255)
    client_contact: str = Field(default="", max_length=255)
    model_filename: str = Field(default="model.stl", min_length=1, max_length=255)
    notes: str = Field(default="", max_length=5000)
    model_preset_id: str | None = Field(
        default=None,
        max_length=64,
        description="ID встроенной демо-модели (bracket / enclosure / gear / shroud)",
    )
    calculation: QuoteCalculateRequest

    @field_validator("client_name", "model_filename")
    @classmethod
    def strip_required(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Поле не может быть пустым.")
        return cleaned

    @field_validator("client_contact", "notes")
    @classmethod
    def strip_optional(cls, v: str) -> str:
        return v.strip()

    @field_validator("model_preset_id")
    @classmethod
    def clean_preset_id(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if cleaned and not re.fullmatch(r"[a-z0-9_-]{1,64}", cleaned):
            raise ValueError("Некорректный идентификатор встроенной модели.")
        return cleaned or None


class OrderUpdateRequest(BaseModel):
    """Обновление метаданных и статуса заказа (без изменения calculation_snapshot)."""

    status: OrderStatus | None = None
    client_name: str | None = Field(default=None, min_length=1, max_length=255)
    client_contact: str | None = Field(default=None, max_length=255)
    model_filename: str | None = Field(default=None, min_length=1, max_length=255)
    notes: str | None = Field(default=None, max_length=5000)

    @field_validator("client_name", "model_filename")
    @classmethod
    def strip_if_set(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Поле не может быть пустым.")
        return cleaned


class OrderStatusUpdateRequest(BaseModel):
    """Смена статуса заказа."""

    status: OrderStatus


class OrderResponse(BaseModel):
    """Полные данные заказа для CRM."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    user_id: UUID
    public_slug: str
    client_name: str
    client_contact: str
    model_filename: str
    status: OrderStatus
    total_price: float
    cost_price: float
    profit: float
    calculation_snapshot: dict[str, Any]
    notes: str
    model_preset_id: str | None = None
    model_format: str | None = None
    has_3d_model: bool = False
    client_confirmed_at: datetime | None = None
    client_comment: str | None = None
    created_at: datetime
    updated_at: datetime
