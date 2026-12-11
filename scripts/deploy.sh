#!/usr/bin/env bash
# Build the four Tokolio images, push them to the local registry, and redeploy
# the matching Coolify apps (build_pack = dockerimage). Run from the repo ROOT.
# Idempotent: safe to re-run. Needs COOLIFY_TOKEN (and optionally COOLIFY_URL).
set -euo pipefail

REG="${REG:-127.0.0.1:5000}"
COOLIFY_URL="${COOLIFY_URL:-http://localhost:8000}"
PROJECT_NAME="${PROJECT_NAME:-Tokolio (UMKMall POS)}"
: "${COOLIFY_TOKEN:?set COOLIFY_TOKEN to a Coolify API token}"
APP_URL="${APP_URL:-https://app.tokolio.com}"

api() { curl -sf -H "Authorization: Bearer ${COOLIFY_TOKEN}" "${COOLIFY_URL}/api/v1$1"; }

build() { # <name> <Dockerfile> [extra build args...]
  local name="$1" dockerfile="$2"; shift 2
  echo "== build ${name} =="
  docker build -f "${dockerfile}" "$@" -t "${REG}/${name}:latest" .
  docker push -q "${REG}/${name}:latest"
}

build umkmall-pos-api     apps/pos-api/Dockerfile
build umkmall-payment-api apps/payment-api/Dockerfile
build umkmall-pos-web     apps/pos-web/Dockerfile
build umkmall-tokolio-web apps/tokolio-web/Dockerfile --build-arg "PUBLIC_APP_URL=${APP_URL}"

echo "== redeploy =="
apps_json="$(api /applications)"
for name in umkmall-pos-api umkmall-payment-api umkmall-pos-web umkmall-tokolio-web; do
  uuid="$(printf '%s' "$apps_json" | jq -r --arg n "$name" '.[] | select(.name==$n) | .uuid' | head -1)"
  if [ -z "$uuid" ]; then echo "!! app not found in Coolify: $name" >&2; exit 1; fi
  curl -sf -X POST -H "Authorization: Bearer ${COOLIFY_TOKEN}" "${COOLIFY_URL}/api/v1/deploy?uuid=${uuid}" >/dev/null
  echo "queued deploy: ${name} (${uuid})"
done

echo "== done: images pushed, deploys queued =="
