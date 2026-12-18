from fastapi import APIRouter

from app.api.v1.analytics import router as analytics_router
from app.api.v1.auth import router as auth_router
from app.api.v1.orders import router as orders_router
from app.api.v1.presets import router as presets_router
from app.api.v1.public import router as public_router
from app.api.v1.quotes import router as quotes_router

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(auth_router)
api_v1_router.include_router(presets_router)
api_v1_router.include_router(quotes_router)
api_v1_router.include_router(orders_router)
api_v1_router.include_router(analytics_router)
api_v1_router.include_router(public_router)
