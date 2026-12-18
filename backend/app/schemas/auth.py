import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

EMAIL_REGEX = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _normalize_and_validate_email(value: str) -> str:
    cleaned = value.strip().lower()
    if not EMAIL_REGEX.match(cleaned):
        raise ValueError("Укажите корректный адрес электронной почты.")
    return cleaned


class UserRegisterRequest(BaseModel):
    """Запрос на регистрацию нового пользователя."""

    email: str = Field(..., max_length=255, description="Электронная почта")
    password: str = Field(..., min_length=6, max_length=72, description="Пароль")
    studio_name: str = Field(
        default="Моя 3D-студия",
        min_length=1,
        max_length=255,
        description="Название студии",
    )
    default_electricity_rate: float = Field(
        default=6.5,
        ge=0,
        le=1000,
        description="Тариф на электроэнергию (руб/кВт·ч)",
    )
    default_labor_rate: float = Field(
        default=500.0,
        ge=0,
        le=100000,
        description="Ставка труда/постобработки (руб/ч)",
    )

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)

    @field_validator("password")
    @classmethod
    def validate_password_bytes(cls, v: str) -> str:
        if len(v.encode("utf-8")) > 72:
            raise ValueError("Пароль слишком длинный (максимум 72 байта).")
        return v

    @field_validator("studio_name")
    @classmethod
    def validate_studio_name(cls, v: str) -> str:
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название студии не может быть пустым.")
        return cleaned


class UserLoginRequest(BaseModel):
    """Запрос на вход по email и паролю."""

    email: str = Field(..., max_length=255)
    password: str = Field(..., min_length=1, max_length=72)

    @field_validator("email")
    @classmethod
    def validate_email(cls, v: str) -> str:
        return _normalize_and_validate_email(v)


class UserProfileUpdateRequest(BaseModel):
    """Обновление настроек профиля и базовых ставок студии."""

    studio_name: str | None = Field(default=None, min_length=1, max_length=255)
    default_electricity_rate: float | None = Field(default=None, ge=0, le=1000)
    default_labor_rate: float | None = Field(default=None, ge=0, le=100000)

    @field_validator("studio_name")
    @classmethod
    def validate_studio_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            raise ValueError("Название студии не может быть пустым.")
        return cleaned


class UserResponse(BaseModel):
    """Данные профиля пользователя."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    studio_name: str
    default_electricity_rate: float
    default_labor_rate: float
    created_at: datetime


class AuthResponse(BaseModel):
    """Ответ авторизации с JWT-токеном и данными пользователя."""

    access_token: str
    token_type: str = "bearer"
    user: UserResponse
