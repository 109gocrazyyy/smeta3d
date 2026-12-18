from collections import defaultdict

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.order import Order, OrderStatus
from app.models.user import User
from app.schemas.analytics import (
    AnalyticsSummaryResponse,
    MaterialUsageItem,
    StatusBreakdownItem,
)

router = APIRouter(prefix="/analytics", tags=["Аналитика студии"])


@router.get(
    "/summary",
    response_model=AnalyticsSummaryResponse,
    summary="Сводная аналитика по выручке, прибыли, статусам и расходу пластика",
)
async def get_analytics_summary(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AnalyticsSummaryResponse:
    result = await db.execute(select(Order).where(Order.user_id == current_user.id))
    orders = result.scalars().all()

    status_stats: dict[OrderStatus, dict[str, float | int]] = {
        status_item: {"count": 0, "revenue": 0.0, "profit": 0.0}
        for status_item in OrderStatus
    }
    material_stats: dict[str, dict[str, float | int]] = defaultdict(
        lambda: {"total_weight_g": 0.0, "orders_count": 0, "total_material_cost": 0.0}
    )

    total_revenue = 0.0
    total_cost = 0.0
    total_profit = 0.0
    active_orders = 0
    completed_orders = 0
    cancelled_orders = 0

    for order in orders:
        bucket = status_stats[order.status]
        bucket["count"] = int(bucket["count"]) + 1
        bucket["revenue"] = round(float(bucket["revenue"]) + float(order.total_price), 2)
        bucket["profit"] = round(float(bucket["profit"]) + float(order.profit), 2)

        if order.status == OrderStatus.CANCELLED:
            cancelled_orders += 1
            continue

        if order.status in (OrderStatus.NEW, OrderStatus.APPROVED, OrderStatus.PRINTING):
            active_orders += 1
        elif order.status in (OrderStatus.DONE, OrderStatus.DELIVERED):
            completed_orders += 1

        total_revenue += float(order.total_price)
        total_cost += float(order.cost_price)
        total_profit += float(order.profit)

        snapshot = order.calculation_snapshot or {}
        filament_info = snapshot.get("filament", {})
        metrics_info = snapshot.get("metrics", {})
        breakdown_info = snapshot.get("breakdown", {})

        material_type = str(filament_info.get("material_type", "Не указан"))
        total_weight_g = float(metrics_info.get("total_weight_g", 0.0) or 0.0)
        material_cost = float(breakdown_info.get("material_cost", 0.0) or 0.0)

        mat_bucket = material_stats[material_type]
        mat_bucket["total_weight_g"] = float(mat_bucket["total_weight_g"]) + total_weight_g
        mat_bucket["orders_count"] = int(mat_bucket["orders_count"]) + 1
        mat_bucket["total_material_cost"] = float(mat_bucket["total_material_cost"]) + material_cost

    total_revenue = round(total_revenue, 2)
    total_cost = round(total_cost, 2)
    total_profit = round(total_profit, 2)
    average_margin_percent = (
        round((total_profit / total_revenue) * 100.0, 2) if total_revenue > 0 else 0.0
    )

    orders_by_status = [
        StatusBreakdownItem(
            status=status_item,
            count=int(status_stats[status_item]["count"]),
            revenue=round(float(status_stats[status_item]["revenue"]), 2),
            profit=round(float(status_stats[status_item]["profit"]), 2),
        )
        for status_item in OrderStatus
    ]

    material_usage = [
        MaterialUsageItem(
            material_type=material_type,
            total_weight_g=round(float(data["total_weight_g"]), 2),
            total_weight_kg=round(float(data["total_weight_g"]) / 1000.0, 3),
            orders_count=int(data["orders_count"]),
            total_material_cost=round(float(data["total_material_cost"]), 2),
        )
        for material_type, data in sorted(
            material_stats.items(),
            key=lambda item: float(item[1]["total_weight_g"]),
            reverse=True,
        )
    ]

    return AnalyticsSummaryResponse(
        total_orders=len(orders),
        active_orders=active_orders,
        completed_orders=completed_orders,
        cancelled_orders=cancelled_orders,
        total_revenue=total_revenue,
        total_cost=total_cost,
        total_profit=total_profit,
        average_margin_percent=average_margin_percent,
        orders_by_status=orders_by_status,
        material_usage=material_usage,
    )
