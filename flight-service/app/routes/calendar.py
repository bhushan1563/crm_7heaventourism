from fastapi import APIRouter

from ..calendar import run_calendar
from ..models import CalendarRequest, CalendarResponse

router = APIRouter()


@router.post("/flights/calendar", response_model=CalendarResponse)
async def calendar(req: CalendarRequest) -> CalendarResponse:
    return await run_calendar(req)
