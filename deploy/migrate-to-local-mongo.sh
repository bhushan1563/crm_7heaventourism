#!/usr/bin/env bash
# Moves the 7Heaven database from MongoDB Atlas onto THIS server, safely.  Run it as root in the Hostinger "Web console".
#
#   bash deploy/migrate-to-local-mongo.sh check        1. read-only: is this server ready, and how big is the Atlas data?
#   bash deploy/migrate-to-local-mongo.sh prepare      2. install/start the new MongoDB on this server (the app keeps running on Atlas)
#   bash deploy/migrate-to-local-mongo.sh rehearse     3. a full practice copy + proof, while the app keeps running (nothing is switched)
#   bash deploy/migrate-to-local-mongo.sh cutover      4. the real move: a few minutes of downtime, final copy, proof, switch, health check
#   bash deploy/migrate-to-local-mongo.sh status       show where the app's data lives right now
#   bash deploy/migrate-to-local-mongo.sh rollback     point the app back at Atlas (see the warning it prints)
#   bash deploy/migrate-to-local-mongo.sh photo-limit 10000   after the move: let the app store up to 10000 MB of photos (it was 350 MB)
#
# What keeps your data safe:
#   * Atlas is only ever READ. Nothing in this script (or in the copy tool) writes, changes or deletes anything in Atlas.
#   * The app is stopped for the final copy, so nobody can add data between "copy" and "switch" - nothing can be missed.
#   * The copy is PROVEN: every stored document on both sides is read as raw bytes and checksummed (plus counts and indexes). The app is
#     switched only if everything is identical. If anything is off, the app is started again on Atlas, exactly as before.
#   * Before switching, a separate full backup of Atlas is written to /var/backups/7heaven-atlas-final (nothing ever deletes it).
#   * The old connection line is saved as backend/.env.before-local-mongo-<time>, and the switch is undone automatically if the app does
#     not come up healthy on the new database.
#   * The new MongoDB listens on this server only (127.0.0.1), with a password; it is not reachable from the internet.
#
# Options:  --yes   do not ask the "type MIGRATE" question (cutover / rollback)
set -Eeuo pipefail

APP_DIR="${APP_DIR:-/var/www/7heaven-crm}"
APP_USER="${APP_USER:-crm}"
PM2_NAME="${PM2_NAME:-7heaven-crm}"
ENV_FILE="${ENV_FILE:-$APP_DIR/backend/.env}"
CONTAINER="${CONTAINER:-7heaven-mongo}"
VOLUME="${VOLUME:-7heaven-mongo-data}"
IMAGE="${IMAGE:-mongo:7.0}"
CRED_FILE="${CRED_FILE:-/root/.7heaven-mongo-credentials}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/7heaven}"                         # the daily backups (the newest 14 are kept, older ones are removed)
ATLAS_BACKUP_DIR="${ATLAS_BACKUP_DIR:-/var/backups/7heaven-atlas-final}"  # the one-off backup of Atlas taken before the move: nothing ever removes it
LOG_FILE="${LOG_FILE:-/var/log/7heaven-migrate.log}"
SCRIPTS_DIR="${MIGRATE_SCRIPTS_DIR:-$APP_DIR/scripts}"
TEST_MODE="${MIGRATE_TEST_MODE:-0}"   # tests only: no root check, no Docker, target given by MIGRATE_TEST_TARGET_URI

ASSUME_YES=0
LIMIT_MB=""
COMMAND=""
for arg in "$@"; do
  case "$arg" in
    --yes) ASSUME_YES=1 ;;
    check|prepare|rehearse|cutover|status|rollback|photo-limit) COMMAND="$arg" ;;
    [0-9]*) LIMIT_MB="$arg" ;;
    *) printf 'Unknown argument: %s\n' "$arg" >&2; exit 2 ;;
  esac
done
if [ -z "$COMMAND" ]; then sed -n '2,20p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2; fi

c_bold=$'\033[1m'; c_green=$'\033[32m'; c_yellow=$'\033[33m'; c_red=$'\033[31m'; c_off=$'\033[0m'
say()  { printf '\n%s==>%s %s\n' "$c_bold" "$c_off" "$*"; }
ok()   { printf '%s  ok%s  %s\n' "$c_green" "$c_off" "$*"; }
warn() { printf '%s warn%s %s\n' "$c_yellow" "$c_off" "$*" >&2; }
die()  { printf '%s fail%s %s\n' "$c_red" "$c_off" "$*" >&2; exit 1; }
note() { printf '      %s\n' "$*"; }

mkdir -p "$(dirname "$LOG_FILE")" 2>/dev/null || true
exec > >(tee -a "$LOG_FILE") 2>&1   # everything printed is also kept in the log (passwords are never printed)

[ "$TEST_MODE" = 1 ] || [ "$(id -u)" = 0 ] || die "Run this as root (the Hostinger Web console is root)."
[ -d "$APP_DIR" ] || die "The app folder $APP_DIR does not exist."
[ -f "$ENV_FILE" ] || die "$ENV_FILE does not exist."

# ---------- small helpers ----------
env_value() { # value of NAME in backend/.env (last one wins), without quotes or a Windows line ending
  grep -E "^$1=" "$ENV_FILE" | tail -n1 | cut -d= -f2- | tr -d "\"'\r" || true
}
as_app() { # run a command line as the app user (the one PM2 runs the app as)
  if [ "$TEST_MODE" = 1 ]; then bash -c "$1"; else runuser -l "$APP_USER" -c "$1"; fi
}

SOURCE_URI="$(env_value MONGODB_URI)"
[ -n "$SOURCE_URI" ] || die "MONGODB_URI is not set in $ENV_FILE."
is_local_uri() { # is this connection string already the MongoDB on this server?
  if [ "$TEST_MODE" = 1 ]; then [ "$1" = "${MIGRATE_TEST_TARGET_URI:-}" ]; return; fi   # tests: both "servers" live on 127.0.0.1
  case "$1" in *@127.0.0.1:*|*//127.0.0.1:*|*@localhost:*|*//localhost:*|*@127.0.0.1/*|*//127.0.0.1/*) return 0 ;; *) return 1 ;; esac
}

db_name() { # the database name inside a connection string ("test" when it has none, like the app)
  U="$1" node -e 'try{const u=new URL(process.env.U);console.log(decodeURIComponent(u.pathname.replace(/^\//,""))||"test")}catch{console.log("test")}'
}
DB_NAME="$(db_name "$SOURCE_URI")"
PORT_VALUE="$(env_value PORT)"; PORT_VALUE="${PORT_VALUE:-5000}"

health_ok() { curl -fsS "http://127.0.0.1:${PORT_VALUE}/api/health" 2>/dev/null | grep -q '"database":"connected"'; }
wait_healthy() { local n; for n in $(seq 1 30); do health_ok && return 0; sleep 2; done; return 1; }

stop_app()  { as_app "pm2 stop $PM2_NAME" >/dev/null 2>&1 || true; }
start_app() { as_app "pm2 restart $PM2_NAME --update-env" >/dev/null 2>&1 || as_app "pm2 start $PM2_NAME" >/dev/null 2>&1 || true; }

set_env_value() { # replace (or add) the line NAME=value in backend/.env, keeping the file's owner and permissions
  local name="$1" value="$2" tmp
  tmp="$(mktemp)"
  awk -v name="$name" -v line="$name=$value" 'BEGIN{d=0} index($0, name "=")==1 { if(!d){print line; d=1}; next } {print} END{ if(!d) print line }' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE"
  rm -f "$tmp"
}
set_env_uri() { set_env_value MONGODB_URI "$1"; }

load_credentials() {
  [ -f "$CRED_FILE" ] || die "The new database has not been prepared yet. Run:  bash deploy/migrate-to-local-mongo.sh prepare"
  # shellcheck disable=SC1090
  . "$CRED_FILE"
  TARGET_URI="mongodb://7heaven_app:${APP_PASSWORD}@127.0.0.1:27017/${DB_NAME}?authSource=${DB_NAME}"
}
use_test_target() { if [ "$TEST_MODE" = 1 ] && [ -n "${MIGRATE_TEST_TARGET_URI:-}" ]; then TARGET_URI="$MIGRATE_TEST_TARGET_URI"; return 0; fi; return 1; }

engine() { # the copy-and-prove tool; the addresses go in through the environment, never on a command line
  ( cd "$APP_DIR" && SOURCE_MONGODB_URI="$SOURCE_URI" TARGET_MONGODB_URI="$TARGET_URI" node "$SCRIPTS_DIR/migrate-mongo.mjs" "$@" )
}

# ---------- safety net ----------
# Whatever goes wrong (even something unforeseen) after the app has been stopped, the app must not be left off: it is started
# again on the database it had before (and the old connection line is put back if the switch had already happened).
CUTOVER_STATE=""   # "" -> "stopped" -> "switched" -> "done" (or "handled" once a failure branch has already cleaned up)
SAVED_ENV=""
on_exit() {
  local rc=$?
  [ "$rc" = 0 ] && return 0
  case "$CUTOVER_STATE" in
    stopped)  warn "Something went wrong before the switch. Starting the app again on its old database (unchanged)."; start_app ;;
    switched) warn "Something went wrong after the switch. Putting the old connection back and starting the app."; [ -n "$SAVED_ENV" ] && cat "$SAVED_ENV" > "$ENV_FILE"; start_app ;;
  esac
  return 0
}
trap on_exit EXIT

# ---------- commands ----------
cmd_status() {
  say "Where the app's data lives"
  if is_local_uri "$SOURCE_URI"; then ok "the app uses the MongoDB on this server (database \"$DB_NAME\")"; else ok "the app uses MongoDB Atlas (database \"$DB_NAME\")"; fi
  if [ "$TEST_MODE" != 1 ] && command -v docker >/dev/null 2>&1; then docker ps -a --filter "name=^${CONTAINER}$" --format '  container: {{.Names}}  {{.Status}}' || true; fi
  health_ok && ok "the app answers and reports its database as connected" || warn "the app does not report a connected database right now"
  ls -1d "$ENV_FILE".before-local-mongo-* 2>/dev/null | sed 's/^/  saved old connection: /' || true
}

cmd_check() {
  say "Checking this server (nothing is changed)"
  is_local_uri "$SOURCE_URI" && die "The app already uses the MongoDB on this server. Nothing to move."
  ok "the app currently uses Atlas, database \"$DB_NAME\""
  if [ "$TEST_MODE" != 1 ]; then
    . /etc/os-release 2>/dev/null && ok "system: ${PRETTY_NAME:-unknown}"
    local free_gb mem_mb
    free_gb="$(df -BG --output=avail / | tail -n1 | tr -dc '0-9')"; mem_mb="$(free -m | awk '/^Mem:/{print $2}')"
    ok "free disk space: ${free_gb} GB; memory: ${mem_mb} MB"
    [ "${free_gb:-0}" -ge 5 ] || die "Less than 5 GB of free disk space. Free some space first."
    command -v docker >/dev/null 2>&1 && ok "Docker is installed ($(docker --version | cut -d, -f1))" || warn "Docker is not installed yet - 'prepare' will install it."
  fi
  say "Reading what Atlas holds (read-only)"
  ( cd "$APP_DIR" && SOURCE_MONGODB_URI="$SOURCE_URI" node "$SCRIPTS_DIR/migrate-mongo.mjs" --inspect ) || die "Atlas could not be read from this server. Check Atlas > Network Access allows this server's IP (the app uses the same connection, so this is unexpected)."
  say "Ready. Next:  bash deploy/migrate-to-local-mongo.sh prepare"
}

ensure_docker() {
  command -v docker >/dev/null 2>&1 && return 0
  say "Installing Docker (it runs the new MongoDB)"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get install -y -qq docker.io >/dev/null 2>&1 || { curl -fsSL https://get.docker.com | sh; }
  systemctl enable --now docker >/dev/null 2>&1 || true
  command -v docker >/dev/null 2>&1 || die "Docker could not be installed."
  ok "Docker installed"
}

cmd_prepare() {
  is_local_uri "$SOURCE_URI" && die "The app already uses the MongoDB on this server."
  ensure_docker
  say "Preparing the new MongoDB on this server"
  umask 077
  if [ ! -f "$CRED_FILE" ]; then
    {
      printf 'ROOT_PASSWORD=%s\n' "$(openssl rand -hex 24)"
      printf 'APP_PASSWORD=%s\n' "$(openssl rand -hex 24)"
    } > "$CRED_FILE"
    chmod 600 "$CRED_FILE"
    ok "database passwords created in $CRED_FILE (only root can read it)"
  else
    ok "database passwords already exist in $CRED_FILE"
  fi
  # shellcheck disable=SC1090
  . "$CRED_FILE"

  if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER"; then
    docker start "$CONTAINER" >/dev/null 2>&1 || true
    ok "the MongoDB container already exists"
  else
    docker pull "$IMAGE" >/dev/null
    docker run -d --name "$CONTAINER" --restart unless-stopped \
      -p 127.0.0.1:27017:27017 -v "$VOLUME:/data/db" --memory 1800m \
      -e MONGO_INITDB_ROOT_USERNAME=root -e MONGO_INITDB_ROOT_PASSWORD="$ROOT_PASSWORD" \
      "$IMAGE" --auth --bind_ip_all --wiredTigerCacheSizeGB 1 >/dev/null
    ok "MongoDB started (data in the Docker volume $VOLUME; reachable from this server only)"
  fi

  local n up=0
  for n in $(seq 1 60); do
    if docker exec -e P="$ROOT_PASSWORD" "$CONTAINER" sh -c 'mongosh --quiet -u root -p "$P" --authenticationDatabase admin --eval "db.runCommand({ping:1}).ok"' 2>/dev/null | grep -q 1; then up=1; break; fi
    sleep 2
  done
  [ "$up" = 1 ] || die "MongoDB did not start. See:  docker logs $CONTAINER"
  ok "MongoDB answers"

  docker exec -e P="$ROOT_PASSWORD" -e A="$APP_PASSWORD" -e D="$DB_NAME" "$CONTAINER" sh -c 'mongosh --quiet -u root -p "$P" --authenticationDatabase admin --eval "
    const d = db.getSiblingDB(process.env.D);
    if (!d.getUser(\"7heaven_app\")) d.createUser({ user: \"7heaven_app\", pwd: process.env.A, roles: [{ role: \"readWrite\", db: process.env.D }] });
    print(\"app user ready\");"' | grep -q "app user ready" || die "The database user for the app could not be created."
  ok "the app's database user exists (it can only use the \"$DB_NAME\" database)"
  say "Prepared. Next:  bash deploy/migrate-to-local-mongo.sh rehearse"
}

cmd_rehearse() {
  is_local_uri "$SOURCE_URI" && die "The app already uses the MongoDB on this server."
  use_test_target || load_credentials
  say "Practice copy: Atlas -> this server (the app keeps running, nothing is switched)"
  local t0; t0="$(date +%s)"
  engine --drop --live || die "The practice copy had a real problem (not just people using the app). Nothing was switched; the app still uses Atlas. Send the lines above to your developer."
  say "Rehearsal finished in $(( $(date +%s) - t0 )) seconds. The real move will take about that long (the app is stopped while it runs). Tiny differences listed above are normal here: people use the app during a rehearsal. The real move stops the app first and is proven exact."
  say "Next, when the team is told and it is a quiet moment:  bash deploy/migrate-to-local-mongo.sh cutover"
}

cmd_cutover() {
  is_local_uri "$SOURCE_URI" && die "The app already uses the MongoDB on this server."
  use_test_target || load_credentials
  local stamp; stamp="$(date +%Y%m%d-%H%M%S)"
  say "THE REAL MOVE"
  note "The app will be OFF for a few minutes: people will see an error page until it is back."
  note "Atlas is not changed. If anything is not identical, the app is started again on Atlas as if nothing happened."
  if [ "$ASSUME_YES" != 1 ]; then
    printf '\nType MIGRATE and press Enter to start (anything else cancels): '
    read -r answer
    [ "$answer" = "MIGRATE" ] || { echo "Cancelled. Nothing was changed."; exit 0; }
  fi

  say "1/6 Stopping the app so no data can change"
  stop_app
  CUTOVER_STATE=stopped
  ok "app stopped"

  say "2/6 Saving a full backup of Atlas (kept for good, in its own folder)"
  mkdir -p "$ATLAS_BACKUP_DIR" 2>/dev/null && chmod 700 "$ATLAS_BACKUP_DIR" 2>/dev/null || true
  if ! ( cd "$APP_DIR" && ENV_FILE="$ENV_FILE" node "$SCRIPTS_DIR/backup-db.mjs" --dir "$ATLAS_BACKUP_DIR" --keep 1000 ); then
    warn "The backup failed - NOT continuing. Starting the app again on Atlas."
    CUTOVER_STATE=handled; start_app; exit 1
  fi
  ok "backup saved in $ATLAS_BACKUP_DIR"

  say "3/6 Copying Atlas -> this server, then proving it is identical"
  if ! engine --drop; then
    warn "The copy is not identical. NOT switching. Starting the app again on Atlas."
    CUTOVER_STATE=handled; start_app
    wait_healthy && ok "the app is running again on Atlas, unchanged" || warn "the app did not report healthy - check: pm2 logs $PM2_NAME"
    exit 1
  fi
  ok "every document, index and byte matches"

  say "4/6 Switching the app to the new database"
  local saved="$ENV_FILE.before-local-mongo-$stamp"
  cp -p "$ENV_FILE" "$saved"; chmod 600 "$saved"; SAVED_ENV="$saved"
  set_env_uri "$TARGET_URI"
  CUTOVER_STATE=switched
  ok "old connection saved as $saved"

  say "5/6 Starting the app and checking it is healthy"
  start_app
  if ! wait_healthy; then
    warn "The app did not become healthy on the new database. Switching back to Atlas."
    cat "$saved" > "$ENV_FILE"
    CUTOVER_STATE=handled
    start_app
    wait_healthy && ok "the app is running on Atlas again, exactly as before" || warn "the app did not report healthy - check: pm2 logs $PM2_NAME"
    exit 1
  fi
  CUTOVER_STATE=done
  ok "the app is healthy and uses the database on this server"

  say "6/6 Checking the daily backup works on the new database"
  if as_app "cd '$APP_DIR' && ENV_FILE='$ENV_FILE' node '$SCRIPTS_DIR/backup-db.mjs' --dir '$BACKUP_DIR' --keep 14"; then ok "a backup of the NEW database was written"; else warn "the backup of the new database failed - run it by hand and look at the message"; fi
  if [ "$TEST_MODE" != 1 ]; then
    crontab -u "$APP_USER" -l 2>/dev/null | grep -q '7heaven-backup' && ok "the daily backup (03:15) is scheduled and now backs up the new database" || warn "no daily backup is scheduled - see docs/MIGRATE_TO_VPS_MONGO.md"
  fi

  say "DONE. The app now uses the database on this server."
  note "1. Open the site, sign in, look at guests, quotations (with photos), chat, HR - everything should be as before."
  note "2. Keep Atlas untouched for at least two weeks as a safety net; do not delete it."
  note "3. Download the backups to your own computer now (the database now lives only on this server): on Windows run scripts\\pull-server-backups.ps1 (see docs/MIGRATE_TO_VPS_MONGO.md)."
  note "4. Photos: the app still limits stored photos to 350 MB. Raise it now that there is room:  bash deploy/migrate-to-local-mongo.sh photo-limit 10000"
  note "5. If something is wrong in the first minutes:  bash deploy/migrate-to-local-mongo.sh rollback"
}

cmd_rollback() {
  local saved; saved="$(ls -1 "$ENV_FILE".before-local-mongo-* 2>/dev/null | tail -n1 || true)"
  [ -n "$saved" ] || die "No saved Atlas connection found ($ENV_FILE.before-local-mongo-*)."
  say "ROLLBACK: point the app back at Atlas"
  warn "Anything people saved AFTER the move is in the server's database, not in Atlas, and will not be visible after rolling back."
  warn "Only roll back in the first minutes after the move. Otherwise ask your developer to copy the newer data back first."
  if [ "$ASSUME_YES" != 1 ]; then
    printf '\nType ROLLBACK and press Enter to continue: '
    read -r answer
    [ "$answer" = "ROLLBACK" ] || { echo "Cancelled. Nothing was changed."; exit 0; }
  fi
  cp -p "$ENV_FILE" "$ENV_FILE.local-mongo-$(date +%Y%m%d-%H%M%S)"
  cat "$saved" > "$ENV_FILE"
  start_app
  wait_healthy && ok "the app uses Atlas again" || warn "the app did not report healthy - check: pm2 logs $PM2_NAME"
}

cmd_photo_limit() {
  [ -n "$LIMIT_MB" ] || die "Say how many MB, for example:  bash deploy/migrate-to-local-mongo.sh photo-limit 10000"
  [ "$LIMIT_MB" -ge 350 ] 2>/dev/null && [ "$LIMIT_MB" -le 40000 ] || die "Choose a number between 350 and 40000 (MB)."
  if [ "$TEST_MODE" != 1 ]; then
    local free_gb; free_gb="$(df -BG --output=avail / | tail -n1 | tr -dc '0-9')"
    [ "$(( free_gb * 1024 ))" -gt "$(( LIMIT_MB + 2048 ))" ] || warn "Only ${free_gb} GB of disk is free: photos up to ${LIMIT_MB} MB plus the rest of the database may not fit."
  fi
  say "Photo storage limit: ${LIMIT_MB} MB"
  set_env_value MEDIA_QUOTA_MB "$LIMIT_MB"
  start_app
  wait_healthy && ok "the app now accepts photos up to ${LIMIT_MB} MB in total (each person's daily limit is separate)" || warn "the app did not report healthy - check: pm2 logs $PM2_NAME"
}

case "$COMMAND" in
  photo-limit) cmd_photo_limit ;;
  check) cmd_check ;;
  prepare) cmd_prepare ;;
  rehearse) cmd_rehearse ;;
  cutover) cmd_cutover ;;
  status) cmd_status ;;
  rollback) cmd_rollback ;;
esac
