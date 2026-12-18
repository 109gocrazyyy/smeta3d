from pydantic import BaseModel

from app.models.order import OrderStatus


class StatusBreakdownItem(BaseModel):
    """Статистика заказов по конкретному статусу."""

    status: OrderStatus
    count: int
    revenue: float
    profit: float


class MaterialUsageItem(BaseModel):
    """Расход филамента по типу материала."""

    material_type: str
    total_weight_g: float
    total_weight_kg: float
    orders_count: int
    total_material_cost: float


class AnalyticsSummaryResponse(BaseModel):
    """Сводная аналитика по заказам студии."""

    total_orders: int
    active_orders: int
    completed_orders: int
    cancelled_orders: int
    total_revenue: float
    total_cost: float
    total_profit: float
    average_margin_percent: float
    orders_by_status: list[StatusBreakdownItem]
    material_usage: list[MaterialUsageItem]
