import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import DateTime, Float, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base

if TYPE_CHECKING:
    from app.models.filament import FilamentPreset
    from app.models.order import Order
    from app.models.printer import PrinterPreset


class User(Base):
    """Пользователь (владелец студии 3D-печати)."""

    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    email: Mapped[str] = mapped_column(
        String(255),
        unique=True,
        index=True,
        nullable=False,
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    studio_name: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        default="Моя 3D-студия",
        server_default="Моя 3D-студия",
    )
    default_electricity_rate: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=6.5,
        server_default="6.5",
    )
    default_labor_rate: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=500.0,
        server_default="500.0",
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    printers: Mapped[list["PrinterPreset"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    filaments: Mapped[list["FilamentPreset"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
    orders: Mapped[list["Order"]] = relationship(
        back_populates="user",
        cascade="all, delete-orphan",
    )
