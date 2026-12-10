"""Background job: re-checks every active price alert on a fixed interval and records whether its target was
met. There is no email/push channel wired up here (none was specified) - a hit is recorded on the alert row
(`last_price`, `last_notified_at`) and surfaces through GET /flights/alerts/{user_id}, for the calling app to
show in its own UI or to poll. Wiring a real notification channel is a separate, explicit follow-up.
"""

import logging

from apscheduler.schedulers.asyncio import AsyncIOScheduler

from .config import settings
from .errors import FlightServiceError
from .models import FlightLeg, SearchRequest
from .search import run_search
from .storage import list_active_alerts, update_alert_check

logger = logging.getLogger("flight_service.scheduler")


async def check_one_alert(alert: dict) -> None:
    try:
        legs = [FlightLeg(date=alert["depart_date"], from_airport=alert["from_airport"], to_airport=alert["to_airport"])]
        if alert["return_date"]:
            legs.append(FlightLeg(date=alert["return_date"], from_airport=alert["to_airport"], to_airport=alert["from_airport"]))
        req = SearchRequest(
            trip=alert["trip"], legs=legs, seat=alert["seat"], passengers=alert["passengers"],
            currency=alert["currency"], filters=alert["filters"], sort="cheapest",
        )
        result = await run_search(req, force_refresh=True, jitter=True)
        price = result.cheapest.price if result.cheapest else None
        met = price is not None and price <= alert["target_price"]
        await update_alert_check(alert["id"], last_price=price, notified=met)
        if met:
            logger.info("alert %s met: price %s <= target %s", alert["id"], price, alert["target_price"])
    except FlightServiceError as exc:
        logger.warning("alert %s check failed: %s", alert["id"], exc.message)


async def check_all_alerts() -> None:
    alerts = await list_active_alerts()
    logger.info("checking %d active alert(s)", len(alerts))
    for alert in alerts:
        await check_one_alert(alert)


def start_scheduler() -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler()
    scheduler.add_job(
        check_all_alerts, "interval", hours=settings.alert_check_interval_hours,
        id="check_alerts", replace_existing=True, max_instances=1,
    )
    scheduler.start()
    return scheduler
