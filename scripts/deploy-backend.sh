#!/usr/bin/env bash
# Zero-downtime Contabo backend deploy (HTTP / API / sockets).
#
# Flow:
#   1. Build the new image (old container keeps serving).
#   2. Start a standby API on 127.0.0.1:3001 from the new image.
#   3. Point Nginx upstream at :3001 and reload.
#   4. Recreate the primary `backend` service on :3000 (+ mediasoup ports).
#   5. Point Nginx back at :3000 and stop the standby.
#
# Sessions stay logged in: JWT_SECRET / DB are unchanged. Mobile only force-
# logouts on HTTP 401 — brief 502s during a bad cutover do not clear tokens.
#
# Voice (mediasoup UDP) drops for callers during step 4 only — one SFU range
# cannot be bound by two containers. Chat / REST keep working via standby.
#
# Usage (on the VPS):
#   cd /srv/team-coach && git pull && ./scripts/deploy-backend.sh
#
# One-time Nginx prep (see DEPLOY.md §4):
#   sudo mkdir -p /etc/nginx/snippets
#   # install team-coach-api-upstream.conf + use `proxy_pass http://team_coach_api;`
#
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

COMPOSE=(docker compose -f docker-compose.prod.yml)
STANDY_NAME="team-coach-backend-standby"
STANDY_PORT=3001
PRIMARY_PORT=3000
UPSTREAM_FILE="${NGINX_UPSTREAM_FILE:-/etc/nginx/snippets/team-coach-api-upstream.conf}"
HEALTH_PATH="/health"
WAIT_SECS="${DEPLOY_HEALTH_TIMEOUT:-120}"

log() { printf '[deploy-backend] %s\n' "$*"; }
die() { printf '[deploy-backend] ERROR: %s\n' "$*" >&2; exit 1; }

env_get() {
  # Read KEY=value from backend/.env.production without sourcing (avoids
  # breaking on spaces / export lines). Strips optional surrounding quotes.
  local key="$1"
  local line
  line="$(grep -E "^${key}=" backend/.env.production 2>/dev/null | tail -n1 || true)"
  [[ -n "$line" ]] || return 0
  local val="${line#*=}"
  val="${val%$'\r'}"
  if [[ "$val" == \"*\" && "$val" == *\" ]]; then
    val="${val:1:-1}"
  elif [[ "$val" == \'*\' && "$val" == *\' ]]; then
    val="${val:1:-1}"
  fi
  printf '%s' "$val"
}

POSTGRES_USER="$(env_get POSTGRES_USER)"
POSTGRES_USER="${POSTGRES_USER:-team_coach}"
POSTGRES_PASSWORD="$(env_get POSTGRES_PASSWORD)"
[[ -n "$POSTGRES_PASSWORD" ]] || die "POSTGRES_PASSWORD missing in backend/.env.production"
POSTGRES_DB="$(env_get POSTGRES_DB)"
POSTGRES_DB="${POSTGRES_DB:-team_coach}"
RUN_MIGRATIONS_VAL="$(env_get RUN_MIGRATIONS)"
RUN_MIGRATIONS_VAL="${RUN_MIGRATIONS_VAL:-false}"

wait_health() {
  local url="$1"
  local deadline=$((SECONDS + WAIT_SECS))
  while (( SECONDS < deadline )); do
    if curl -fsS --max-time 3 "$url" >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

write_upstream() {
  local port="$1"
  local tmp
  tmp="$(mktemp)"
  cat >"$tmp" <<EOF
# Managed by scripts/deploy-backend.sh — do not edit by hand during deploys.
upstream team_coach_api {
    server 127.0.0.1:${port};
    keepalive 32;
}
EOF
  if [[ -w "$(dirname "$UPSTREAM_FILE")" ]] || [[ -w "$UPSTREAM_FILE" ]]; then
    mv "$tmp" "$UPSTREAM_FILE"
  else
    sudo mv "$tmp" "$UPSTREAM_FILE"
  fi
}

reload_nginx() {
  if command -v nginx >/dev/null 2>&1; then
    if nginx -t 2>/dev/null; then
      sudo systemctl reload nginx
    else
      sudo nginx -t
      sudo systemctl reload nginx
    fi
  else
    log "nginx not found on PATH — skipped reload (upstream file updated: $UPSTREAM_FILE)"
  fi
}

compose_project() {
  # docker compose labels containers with project_service_N
  local name
  name="$("${COMPOSE[@]}" ps -q backend 2>/dev/null | head -n1)"
  if [[ -z "$name" ]]; then
    die "backend container not running — start once with: docker compose -f docker-compose.prod.yml up -d"
  fi
  docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' "$name"
}

compose_network() {
  local project="$1"
  # Default compose network name
  local net="${project}_internal"
  if docker network inspect "$net" >/dev/null 2>&1; then
    printf '%s' "$net"
    return
  fi
  # Fallback: first network attached to the running backend
  docker inspect -f '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}{{end}}' \
    "$("${COMPOSE[@]}" ps -q backend)" | head -n1
}

uploads_volume() {
  local project="$1"
  local vol="${project}_uploads"
  if docker volume inspect "$vol" >/dev/null 2>&1; then
    printf '%s' "$vol"
    return
  fi
  # Named volume from compose file key "uploads"
  docker inspect -f '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' \
    "$("${COMPOSE[@]}" ps -q backend)"
}

cleanup_standby() {
  docker rm -f "$STANDY_NAME" >/dev/null 2>&1 || true
}

if [[ ! -f "$UPSTREAM_FILE" ]]; then
  die "Missing $UPSTREAM_FILE — create it once (DEPLOY.md §4) before using this script"
fi

log "Building backend image…"
"${COMPOSE[@]}" build backend

PROJECT="$(compose_project)"
NETWORK="$(compose_network "$PROJECT")"
UPLOADS="$(uploads_volume "$PROJECT")"
[[ -n "$NETWORK" ]] || die "Could not resolve compose network"
[[ -n "$UPLOADS" ]] || die "Could not resolve uploads volume"

# Use the Compose image *tag*, not `images -q` short IDs — under containerd /
# BuildKit those truncated sha256 refs often fail with "No such image".
IMAGE_REF="${PROJECT}-backend:latest"
if ! docker image inspect "$IMAGE_REF" >/dev/null 2>&1; then
  # Older compose naming / explicit image: line — ask the running service.
  IMAGE_REF="$(
    docker inspect -f '{{index .Config.Image}}' \
      "$("${COMPOSE[@]}" ps -q backend)" 2>/dev/null || true
  )"
fi
[[ -n "$IMAGE_REF" ]] || die "Could not resolve backend image tag"
docker image inspect "$IMAGE_REF" >/dev/null 2>&1 \
  || die "Image not found after build: $IMAGE_REF"

log "project=$PROJECT network=$NETWORK uploads=$UPLOADS image=$IMAGE_REF"

cleanup_standby

DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}?schema=public"

log "Starting standby on 127.0.0.1:${STANDY_PORT}…"
# shellcheck disable=SC2086
docker run -d \
  --name "$STANDY_NAME" \
  --network "$NETWORK" \
  --env-file backend/.env.production \
  -e NODE_ENV=production \
  -e DATABASE_URL="$DATABASE_URL" \
  -e VOICE_SELF_HOSTED=false \
  -e RUN_MIGRATIONS="$RUN_MIGRATIONS_VAL" \
  -p "127.0.0.1:${STANDY_PORT}:3000" \
  -v "${UPLOADS}:/app/uploads" \
  "$IMAGE_REF" >/dev/null

log "Waiting for standby ${HEALTH_PATH}…"
if ! wait_health "http://127.0.0.1:${STANDY_PORT}${HEALTH_PATH}"; then
  docker logs "$STANDY_NAME" 2>&1 | tail -n 80 || true
  cleanup_standby
  die "Standby failed health check within ${WAIT_SECS}s"
fi

log "Switching Nginx → :${STANDY_PORT}"
write_upstream "$STANDY_PORT"
reload_nginx

log "Recreating primary backend on :${PRIMARY_PORT}…"
"${COMPOSE[@]}" up -d --force-recreate --no-deps backend

log "Waiting for primary ${HEALTH_PATH}…"
if ! wait_health "http://127.0.0.1:${PRIMARY_PORT}${HEALTH_PATH}"; then
  docker logs "$("${COMPOSE[@]}" ps -q backend)" 2>&1 | tail -n 80 || true
  log "Primary unhealthy — leaving Nginx on standby :${STANDY_PORT}"
  die "Primary failed health check; fix logs then re-run or switch upstream manually"
fi

log "Switching Nginx → :${PRIMARY_PORT}"
write_upstream "$PRIMARY_PORT"
reload_nginx

cleanup_standby
log "Done. API stayed up via standby during recreate. Users keep their sessions (JWT_SECRET unchanged)."
