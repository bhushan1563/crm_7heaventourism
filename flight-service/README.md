# Flight Check service

Flight price search and comparison against Google Flights, built on the open-source
[`fast-flights`](https://pypi.org/project/fast-flights/) (pinned to `3.1.0`). No paid APIs, no other flight
data provider, no Playwright/Selenium.

This is a **separate Python service**, not part of the Node/Express backend in `../backend`. The CRM's Node
backend calls it over HTTP (see `../backend/src/controllers/flightCheckController.js`); the frontend never
calls it directly. It is **not wired into the repo's automatic GitHub Actions deploy** - see "Deploying
alongside the CRM" below for what that takes.

## The bug this fixes

`fast-flights==3.1.0`'s own parser (`fast_flights/parser.py`) only reads Google's "other flights" list
(`payload[3][0]`) and skips the "top flights" list (`payload[2][0]`), which commonly holds the cheapest and
nonstop fares. Confirmed while building this: a live DEL-BOM search on `2026-12-10` returned 5 nonstop
itineraries (IndiGo, Akasa Air, Air India Express, Air India, SpiceJet) in the "top" section that did **not**
appear anywhere in "other" - the upstream parser silently drops them every time.

`app/parser_fixed.py` is a corrected, self-contained copy of `parse_js` (it does not edit `site-packages`):
it reads both `payload[2][0]` and `payload[3][0]`, tags each itinerary with its `section`, and de-duplicates
by `(airlines, each segment's from/to + departure date/time)`.

## Data-integrity rules (what this service will never do)

- Never fabricate, estimate, average or interpolate a price. A value Google did not return comes back as
  `null`, shown by the caller as "Price unavailable" - see `price: int | None` throughout.
- Every itinerary carries `currency`, `fetched_at` (UTC ISO-8601), `source: "google_flights"`, `section`
  (`top`/`other`) and `verify_url` (the exact `query.url()` a person can open to check it and book).
- Every IATA code is checked against `airportsdata` before querying; an unknown code is a 400, not a guess.
- A date in the past, not a real calendar date, or more than 330 days ahead is refused (400).
- Times are each airport's **local** time, exactly as Google returns them - never converted. An arrival the
  next day sets `arrival_next_day: true` on that segment rather than silently showing an earlier clock time.
- A consent page, a captcha, a missing data script, or a page that fails to parse raises a typed error
  (`BlockedError` / `ParseError`) - it is never turned into an empty list that would look the same as "no
  flights were found". A page that parses cleanly but genuinely has no itineraries raises `NoFlightsError`,
  which the API turns into an explicit `{"itineraries": [], "count": 0, ...}` - visibly different, in the
  response itself, from "we could not tell".
- A cached answer always reports its age (`cache_age_seconds`); nothing pretends to be fresher than it is.

## Setup

```bash
cd flight-service
python -m venv .venv
. .venv/Scripts/activate   # Windows; on macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt   # includes requirements.txt, plus pytest for local testing
cp .env.example .env                  # optional - every setting has a default
uvicorn app.main:app --reload --port 8008
```

Open `http://localhost:8008/docs` for the interactive OpenAPI docs.

### Docker

```bash
docker build -t flight-check-service .
docker run -p 8008:8008 -v flight_check_data:/data flight-check-service
```

## Tests

```bash
pytest                          # unit + API tests (fast, offline, no network)
RUN_LIVE_TESTS=1 pytest tests/test_live_accuracy.py   # real Google Flights, 12 routes - run nightly, not on every commit
```

- `tests/test_parser.py` - the bug fix itself (both sections present, de-duplication, null price, a
  multi-segment itinerary, every error path), against small HTML fixtures in `tests/fixtures/`. Those
  fixtures are real Google Flights response payloads, trimmed down to a handful of rows and re-wrapped in the
  same `<script class="ds:1">AF_initDataCallback({...})</script>` shape as the real page, so they exercise
  the real parsing path without committing a multi-megabyte page to the repo.
- `tests/test_errors.py` - invalid IATA code, past date, too-far-ahead date, malformed date.
- `tests/test_api.py` - every route through FastAPI's `TestClient`, with the Google fetch mocked (so it never
  touches the network): search, caching, compare, calendar, alerts (create/list/delete, including that
  deleting someone else's alert is refused), history, health.
- `tests/test_live_accuracy.py` - the real "does our cheapest price match Google Flights" check, skipped
  unless `RUN_LIVE_TESTS=1`.

## API

See `/docs` for full request/response schemas (generated from the Pydantic models in `app/models.py`).

| Method & path | Purpose |
|---|---|
| `POST /flights/search` | One query (one-way / round-trip / multi-city), with every filter and a `sort`. |
| `POST /flights/compare` | N origins x M destinations; cheapest / cheapest nonstop / fastest per pair, ranked. |
| `POST /flights/calendar` | One route, a date range (max 31 days): cheapest price per day + the overall cheapest day. |
| `POST /flights/alerts` | Save a route + target price. |
| `GET /flights/alerts/{user_id}` | That user's active alerts. |
| `DELETE /flights/alerts/{alert_id}?user_id=...` | Deactivates an alert (must belong to that user). |
| `GET /flights/history` | Past search results for one route (`from_airport`, `to_airport`). |
| `GET /health` | `last_successful_fetch_at`, the last fetch error if any, and which cache backend is active. |

### Example response item (`SearchResponse.itineraries[]`)

```json
{
  "price": 6061, "currency": "INR", "airlines": ["IndiGo"], "stops": 0,
  "total_duration_min": 135, "section": "top",
  "segments": [{ "from": {"code": "DEL", "name": "Indira Gandhi International Airport"},
                 "to": {"code": "BOM", "name": "Chhatrapati Shivaji Maharaj International Airport Mumbai"},
                 "departure": "2027-01-09T14:10:00", "arrival": "2027-01-09T16:25:00",
                 "arrival_next_day": false, "duration_min": 135, "aircraft": "Airbus A321neo" }],
  "co2_grams": 95000, "co2_typical_grams": 117000,
  "fetched_at": "2026-12-10T16:50:00Z", "source": "google_flights",
  "verify_url": "https://www.google.com/travel/flights/search?tfs=...&hl=en&curr=INR",
  "badges": ["cheapest", "nonstop"]
}
```

## Reliability

- **Cache**: SQLite by default (`SQLITE_PATH`), or Redis when `REDIS_URL` is set (search results only - price
  history and alerts always live in SQLite, so they survive even without Redis). TTL 3h for search, 6h for
  calendar scans (`SEARCH_CACHE_TTL_SECONDS` / `CALENDAR_CACHE_TTL_SECONDS`).
- **Rate limiting**: a global semaphore + minimum gap between requests to Google
  (`FLIGHTS_MAX_CONCURRENCY`, `FLIGHTS_RATE_LIMIT_SECONDS`, with jitter for compare/calendar/alert batch jobs) -
  see `app/ratelimit.py`. There is no separate per-caller limit on this service's own API: this service is only
  ever reached through the CRM backend's own proxy, so every caller would share one source IP and a per-IP
  limit would become a single global gate across the whole CRM instead of a per-caller one. The backend's own
  `flightCheckLimiter` (`backend/src/middleware/rateLimit.js`) rate-limits per signed-in user/IP instead, at
  the layer that can actually see who is asking.
- **Retries & blocks**: 2 retries with exponential backoff on a network error or a blocked/consent page; a
  consent page is retried once with a `CONSENT=YES+...` cookie set directly on the HTTP client, then the next
  proxy from `PROXY_LIST` (optional - the service works without any proxy) is tried.
- **Logging**: every fetch logs the route, attempt number, proxy used, latency and whether it was blocked
  (`app/google_client.py`); every completed search logs the itinerary count and the top/other section split
  (`app/search.py`).
- **Alerts**: a background job (`app/scheduler.py`, APScheduler) re-checks every active alert every
  `ALERT_CHECK_INTERVAL_HOURS` (default 6) and records whether the target price was met. There is **no**
  email/push notification channel wired up - none was specified. A met alert is recorded on the row
  (`last_price`, `last_notified_at`) and surfaces through `GET /flights/alerts/{user_id}`; the calling app
  polls that (or a future webhook could be added as an explicit follow-up).

## Known limits

- Google's own "Cheapest" tab on the website can show one extra fare that loads separately and is not present
  in the page's initial data at all - no parser change can recover a fare Google never sent. `verify_url` on
  every itinerary is there so someone can check by eye when it matters.
- This is an unofficial scraper of a page Google can change at any time. `/health` and the nightly live
  accuracy test (`tests/test_live_accuracy.py`) are the way to notice a parsing break quickly; this is not
  guaranteed to keep working indefinitely.
- At high request volume Google may block the server's IP outright. Caching reduces how often that can
  happen; `PROXY_LIST` is there for when it is not enough.
- `total_duration_min` is Google's own total-trip-time field (confirmed against both a nonstop and a
  one-stop real itinerary while building this - see `tests/test_parser.py`), not a value computed from the
  segment timestamps: those are each in local airport time, so a naive subtraction across a layover in a
  different timezone would be wrong.
- The `/health` state is in-memory, so it resets on restart and does not share state across multiple worker
  processes - fine for the single small instance this is designed to run as.

## Deploying alongside the CRM

The main repo's `npm` scripts and its GitHub Actions deploy (`.github/workflows/deploy.yml`) build and run
only the Node backend and the React frontend - **this service is not part of that pipeline**, and nothing
here changes it automatically; a push to `main` never starts or restarts it.

On a server already set up with `deploy/setup-vps.sh`, one-time setup is a single script, run as root from
the app's checkout:

```bash
cd /var/www/7heaven-crm && bash deploy/setup-flight-service.sh
```

It installs Python if needed, creates `flight-service/.venv` and installs `requirements.txt` into it, writes
`flight-service/.env` (from `.env.example`) with a persistent SQLite path, starts it under PM2 as its own app
(`flight-check-service`, `deploy/ecosystem.flight.config.cjs`, bound to `127.0.0.1:8008` only - never exposed
publicly, so Nginx/the firewall need no changes), and adds `FLIGHT_SERVICE_URL=http://127.0.0.1:8008` to
`backend/.env`, restarting the main app so it picks that up. Safe to run again.

It is a separate PM2 app on purpose: the main app's `pm2 startOrReload` (run on every deploy) never touches
it, so a routine `git push` to `main` cannot break a Flight Check that is already running, and this service
cannot hold up the regular deploy either. Re-run `deploy/setup-flight-service.sh` yourself after pulling a
change here (a new dependency, a code change in `flight-service/app`).

Prefer Docker instead? Build the image here (`docker build -t flight-check-service .`) and run it with
`--restart unless-stopped -p 127.0.0.1:8008:8008`, then do steps 3-4 above by hand.
