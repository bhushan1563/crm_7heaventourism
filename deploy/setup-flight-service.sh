#!/usr/bin/env bash
# One-time setup of the separate Flight Check (Python) service alongside an already-running 7Heaven CRM server
# (see deploy/setup-vps.sh). Run as root, from the app's checkout:
#
#   cd /var/www/7heaven-crm && bash deploy/setup-flight-service.sh
#
# What it does (safe to run again; it skips what is already done):
#   1. installs Python 3 + venv/pip if missing
#   2. creates flight-service/.venv and installs flight-service/requirements.txt into it
#   3. writes flight-service/.env (from .env.example) with a persistent SQLITE_PATH, if it does not exist yet
#   4. starts/reloads it under PM2 as "flight-check-service", listening on 127.0.0.1:8008 only (not public;
#      this is deliberately a SEPARATE PM2 app from the main one - a push to main does not restart it)
#   5. adds FLIGHT_SERVICE_URL=http://127.0.0.1:8008 to backend/.env if it is not already set, and restarts
#      the main CRM app so it picks that up
#
# This script is never run by .github/workflows/deploy.yml or deploy/deploy.sh - see flight-service/README.md
# > "Deploying alongside the CRM" for why.
set -Eeuo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_USER="crm"
PORT="8008"

c_bold=$'\033[1m'; c_green=$'\033[32m'; c_yellow=$'\033[33m'; c_off=$'\033[0m'
say()  { printf '\n%s==>%s %s\n' "$c_bold" "$c_off" "$*"; }
ok()   { printf '%s  ok%s  %s\n' "$c_green" "$c_off" "$*"; }
warn() { printf '%s warn%s %s\n' "$c_yellow" "$c_off" "$*" >&2; }

[ "$(id -u)" = 0 ] || { echo "Run this as root (it installs packages and writes files owned by $APP_USER)." >&2; exit 1; }
[ -d "$APP_DIR/flight-service" ] || { echo "flight-service/ not found under $APP_DIR - is this the right checkout?" >&2; exit 1; }
id "$APP_USER" >/dev/null 2>&1 || { echo "User '$APP_USER' does not exist yet - run deploy/setup-vps.sh first." >&2; exit 1; }

# The repo is owned by $APP_USER; git (run here as root) otherwise refuses it as "dubious ownership".
git config --global --add safe.directory "$APP_DIR" 2>/dev/null || true

# Run a command line as the app user, from flight-service/ (same pattern as deploy/setup-vps.sh's as_app()).
as_app() { runuser -l "$APP_USER" -c "cd '$APP_DIR/flight-service' && $*"; }

say "Python runtime"
apt-get update -y
apt-get install -y python3 python3-pip
# The venv module ships separately from python3 itself, under a name tied to the exact version (e.g.
# python3.14-venv on newer Ubuntu) - try both the generic and version-pinned package; either may 404 harmlessly.
apt-get install -y python3-venv || true
PYMINOR="$(python3 -c 'import sys; print(sys.version_info[1])')"
apt-get install -y "python3.${PYMINOR}-venv" || true
PYVER="$(python3 -c 'import sys; print(f"{sys.version_info[0]}.{sys.version_info[1]}")')"
ok "python3 $PYVER"
python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)' \
  || warn "flight-service expects Python 3.11+; found $PYVER. It may still work, but this is untested."

say "Virtual environment and dependencies"
# A previous failed attempt can leave a half-built .venv (present, but without a working pip) - rebuild it then.
if [ ! -x "$APP_DIR/flight-service/.venv/bin/pip" ]; then
  rm -rf "$APP_DIR/flight-service/.venv"
  as_app "python3 -m venv .venv"
fi
as_app ".venv/bin/pip install -q --upgrade pip"
as_app ".venv/bin/pip install -q -r requirements.txt"
ok "dependencies installed into flight-service/.venv"

say "flight-service/.env"
if [ ! -f "$APP_DIR/flight-service/.env" ]; then
  DATA_DIR="$APP_DIR/flight-service/data"
  mkdir -p "$DATA_DIR"
  sed -e "s#^SQLITE_PATH=.*#SQLITE_PATH=$DATA_DIR/flights.db#" "$APP_DIR/flight-service/.env.example" > "$APP_DIR/flight-service/.env"
  chown "$APP_USER:$APP_USER" "$APP_DIR/flight-service/.env" "$DATA_DIR"
  chmod 600 "$APP_DIR/flight-service/.env"
  ok "wrote flight-service/.env (SQLITE_PATH=$DATA_DIR/flights.db)"
else
  ok "flight-service/.env already exists - left as is"
fi

say "PM2 process (flight-check-service, 127.0.0.1:$PORT only)"
runuser -l "$APP_USER" -c "cd '$APP_DIR' && pm2 startOrReload deploy/ecosystem.flight.config.cjs --update-env"
runuser -l "$APP_USER" -c "pm2 save" >/dev/null

say "Wiring it into the main app"
cd "$APP_DIR"
if grep -qE '^FLIGHT_SERVICE_URL=' backend/.env 2>/dev/null; then
  ok "FLIGHT_SERVICE_URL already set in backend/.env - left as is"
else
  printf '\nFLIGHT_SERVICE_URL=http://127.0.0.1:%s\n' "$PORT" >> backend/.env
  ok "added FLIGHT_SERVICE_URL=http://127.0.0.1:$PORT to backend/.env"
fi
runuser -l "$APP_USER" -c "pm2 restart 7heaven-crm --update-env" >/dev/null

say "Checking it answers"
for attempt in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
    ok "flight-check-service is up on 127.0.0.1:$PORT. Done - open Flight Check in the app and try a search."
    exit 0
  fi
  sleep 2
done
echo "It did not answer within 30s. Logs: pm2 logs flight-check-service --lines 50 --nostream" >&2
exit 1
