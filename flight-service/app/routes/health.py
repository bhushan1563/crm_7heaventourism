from fastapi import APIRouter

from .. import health_state
from ..config import settings
from ..models import HealthResponse

router = APIRouter()


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    state = health_state.snapshot()
    status = "ok" if state["last_fetch_error"] is None else "degraded"
    return HealthResponse(
        status=status,
        last_successful_fetch_at=state["last_successful_fetch_at"],
        last_fetch_error=state["last_fetch_error"],
        cache_backend="redis" if settings.redis_url else "sqlite",
    )
