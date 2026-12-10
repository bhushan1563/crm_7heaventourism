from fastapi import APIRouter, Query

from ..airports import validate_airport
from ..models import HistoryPoint
from .. import storage

router = APIRouter()


@router.get("/flights/history", response_model=list[HistoryPoint])
async def history(from_airport: str = Query(...), to_airport: str = Query(...), limit: int = Query(100, ge=1, le=1000)) -> list[HistoryPoint]:
    validate_airport(from_airport)
    validate_airport(to_airport)
    rows = await storage.get_price_history(from_airport=from_airport.upper(), to_airport=to_airport.upper(), limit=limit)
    return [HistoryPoint(**r) for r in rows]
