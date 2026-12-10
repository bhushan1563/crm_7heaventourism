import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import JSONResponse

from .errors import FlightServiceError
from .routes import alerts, calendar, compare, health, history, search
from .scheduler import start_scheduler
from .storage import init_db

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

_scheduler = None


@asynccontextmanager
async def lifespan(app: FastAPI):
    global _scheduler
    await init_db()
    _scheduler = start_scheduler()
    yield
    if _scheduler:
        _scheduler.shutdown(wait=False)


app = FastAPI(
    title="Flight Check service",
    description=(
        "Open-source Google Flights price search and comparison, built on fast-flights. See README.md for the "
        "cheapest-fare parser fix, data-integrity rules and known limits."
    ),
    version="1.0.0",
    lifespan=lifespan,
)


@app.exception_handler(FlightServiceError)
async def flight_service_error_handler(request, exc: FlightServiceError):
    return JSONResponse(status_code=exc.http_status, content={"error": type(exc).__name__, "message": exc.message})


app.include_router(search.router)
app.include_router(compare.router)
app.include_router(calendar.router)
app.include_router(alerts.router)
app.include_router(history.router)
app.include_router(health.router)
