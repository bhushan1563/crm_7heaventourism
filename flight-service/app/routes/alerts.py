from fastapi import APIRouter, HTTPException

from ..airports import validate_airport
from ..errors import DuplicateAlertError
from ..models import Alert, AlertCreateRequest
from ..search import validate_date
from .. import storage

router = APIRouter()


@router.post("/flights/alerts", response_model=Alert)
async def create_alert(req: AlertCreateRequest) -> Alert:
    validate_airport(req.from_airport)
    validate_airport(req.to_airport)
    validate_date(req.depart_date, "the travel date")
    if req.return_date:
        validate_date(req.return_date, "the return date")

    existing = await storage.find_active_alert(
        user_id=req.user_id, from_airport=req.from_airport, to_airport=req.to_airport,
        depart_date=req.depart_date, return_date=req.return_date, trip=req.trip,
    )
    if existing:
        raise DuplicateAlertError("You already have an active price alert for this route, date and trip type.")

    row = await storage.create_alert(
        user_id=req.user_id, from_airport=req.from_airport, to_airport=req.to_airport,
        depart_date=req.depart_date, return_date=req.return_date, trip=req.trip, seat=req.seat,
        currency=req.currency, target_price=req.target_price, passengers=req.passengers.model_dump(),
        filters=req.filters.model_dump(),
    )
    return Alert(**row)


@router.get("/flights/alerts/{user_id}", response_model=list[Alert])
async def list_alerts(user_id: str) -> list[Alert]:
    rows = await storage.list_alerts(user_id)
    return [Alert(**r) for r in rows]


@router.delete("/flights/alerts/{alert_id}")
async def delete_alert(alert_id: str, user_id: str) -> dict:
    ok = await storage.deactivate_alert(alert_id, user_id)
    if not ok:
        raise HTTPException(status_code=404, detail="No such alert for this user.")
    return {"ok": True}
