from fastapi import APIRouter, Depends

from ..calendar import run_calendar
from ..models import CalendarRequest, CalendarResponse
from ..ratelimit import rate_limited

router = APIRouter()


@router.post("/flights/calendar", response_model=CalendarResponse, dependencies=[Depends(rate_limited)])
async def calendar(req: CalendarRequest) -> CalendarResponse:
    return await run_calendar(req)
