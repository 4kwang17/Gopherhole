#!/usr/bin/env bash
# deploy.sh -- Build and deploy Gopherhole to a GCE VM.
# Usage: deploy.sh [--dry-run] [--tls] <instance> <zone> <project> <public_hostname>
# Or set: GCE_INSTANCE, GCE_ZONE, GCE_PROJECT, PUBLIC_HOSTNAME
# --dry-run  Print the plan without doing anything.
# --tls      Pass --tls to install.sh, which runs Certbot to obtain a TLS certificate.
#            Omit for a plain-HTTP deployment. Only use this after DNS is pointing at the VM.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GCE_DIR="${REPO_ROOT}/deploy/gce"
REMOTE_TMP="/tmp/gopherhole-deploy"
DRY_RUN=false
ENABLE_TLS=false
ARGS=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --tls)     ENABLE_TLS=true ;;
    *)         ARGS+=("$arg") ;;
  esac
done
GCE_INSTANCE="${ARGS[0]:-${GCE_INSTANCE:-}}"
GCE_ZONE="${ARGS[1]:-${GCE_ZONE:-}}"
GCE_PROJECT="${ARGS[2]:-${GCE_PROJECT:-}}"
PUBLIC_HOSTNAME="${ARGS[3]:-${PUBLIC_HOSTNAME:-}}"
missing=()
[[ -z "$GCE_INSTANCE"    ]] && missing+=("GCE_INSTANCE")
[[ -z "$GCE_ZONE"        ]] && missing+=("GCE_ZONE")
[[ -z "$GCE_PROJECT"     ]] && missing+=("GCE_PROJECT")
[[ -z "$PUBLIC_HOSTNAME" ]] && missing+=("PUBLIC_HOSTNAME")
if [[ ${#missing[@]} -gt 0 ]]; then
  echo "deploy.sh: missing required values: ${missing[*]}" >&2
  echo "Usage: deploy.sh [--dry-run] <instance> <zone> <project> <public_hostname>" >&2
  exit 1
fi

step() { echo "==> $*"; }
info() { echo "    $*"; }
fail() { echo "deploy.sh: FAILED: $*" >&2; exit 1; }

if "$DRY_RUN"; then
  echo ""
  echo "deploy.sh DRY RUN -- nothing will be executed."
  echo ""
  echo "Target: instance=$GCE_INSTANCE zone=$GCE_ZONE project=$GCE_PROJECT hostname=$PUBLIC_HOSTNAME tls=$ENABLE_TLS"
  echo ""
  echo "Steps:"
  echo "  1. npm run build"
  echo "  2. mkdir -p bench/results"
  echo "  3. Create archive containing:"
  echo "       packages/server/dist/main.js"
  echo "       apps/web/dist/"
  echo "       bench/results/"
  echo "  4. gcloud compute scp <archive> install.sh gopherhole.service nginx-gopherhole.conf ${GCE_INSTANCE}:${REMOTE_TMP}/"
  if "$ENABLE_TLS"; then
    echo "  5. gcloud compute ssh ${GCE_INSTANCE} sudo bash ${REMOTE_TMP}/install.sh --tls <archive> ${PUBLIC_HOSTNAME}"
  else
    echo "  5. gcloud compute ssh ${GCE_INSTANCE} sudo bash ${REMOTE_TMP}/install.sh <archive> ${PUBLIC_HOSTNAME}"
    echo "     (plain HTTP; re-run with --tls after DNS is set to enable HTTPS)"
  fi
  echo "  6. Verify: Gopher root menu on ${PUBLIC_HOSTNAME}:70 ends with '.' line (retrying up to 20 s)"
  if "$ENABLE_TLS"; then
    echo "  7. Verify: GET https://${PUBLIC_HOSTNAME}/healthz returns ok"
    echo "     Confirm: GET http://${PUBLIC_HOSTNAME}/healthz returns a 3xx redirect to https"
    echo "  8. Verify: GET https://${PUBLIC_HOSTNAME}/api/info reports gopherHost=${PUBLIC_HOSTNAME} gopherPort=70"
  else
    echo "  7. Verify: GET http://${PUBLIC_HOSTNAME}/healthz returns ok"
    echo "  8. Verify: GET http://${PUBLIC_HOSTNAME}/api/info reports gopherHost=${PUBLIC_HOSTNAME} gopherPort=70"
  fi
  echo ""
  exit 0
fi

for tool in gcloud tar curl nc; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required but not found on PATH"
done

step "Building..."
cd "$REPO_ROOT" && npm run build
mkdir -p "${REPO_ROOT}/bench/results"

ARCHIVE="$(mktemp /tmp/gopherhole-XXXXXX.tar.gz)"
trap 'rm -f "$ARCHIVE"' EXIT

step "Creating release archive: $ARCHIVE"
tar -czf "$ARCHIVE" -C "$REPO_ROOT" packages/server/dist apps/web/dist bench/results
info "Archive size: $(du -sh "$ARCHIVE" | cut -f1)"
info "Contents (first 40):"
{ tar -tzf "$ARCHIVE" || true; } | head -40 | sed 's/^/    /'

step "Copying files to $GCE_INSTANCE..."
gcloud compute ssh "${GCE_INSTANCE}" --zone="${GCE_ZONE}" --project="${GCE_PROJECT}" \
  --command="mkdir -p ${REMOTE_TMP}"
gcloud compute scp \
  "$ARCHIVE" \
  "${GCE_DIR}/install.sh" \
  "${GCE_DIR}/gopherhole.service" \
  "${GCE_DIR}/nginx-gopherhole.conf" \
  "${GCE_INSTANCE}:${REMOTE_TMP}/" \
  --zone="${GCE_ZONE}" --project="${GCE_PROJECT}"

REMOTE_ARCHIVE="${REMOTE_TMP}/$(basename "$ARCHIVE")"
INSTALL_FLAGS=""
"$ENABLE_TLS" && INSTALL_FLAGS="--tls"
step "Running install.sh on $GCE_INSTANCE (tls=$ENABLE_TLS)..."
gcloud compute ssh "${GCE_INSTANCE}" --zone="${GCE_ZONE}" --project="${GCE_PROJECT}" \
  --command="sudo bash ${REMOTE_TMP}/install.sh ${INSTALL_FLAGS} ${REMOTE_ARCHIVE} ${PUBLIC_HOSTNAME}"

step "Verifying deployment..."
step "  (a) Gopher root menu on ${PUBLIC_HOSTNAME}:70 (retrying up to 20 s)"
GOPHER_OK=false
for _attempt in $(seq 1 20); do
  GOPHER_OUT="$(printf '\r\n' | nc -q5 -w5 "${PUBLIC_HOSTNAME}" 70 2>/dev/null || true)"
  LAST_LINE="$(printf '%s' "$GOPHER_OUT" | tr -d '\r' | awk 'NF' | tail -1)"
  if [[ "$LAST_LINE" == "." ]]; then
    GOPHER_OK=true
    break
  fi
  sleep 1
done
if "$GOPHER_OK"; then
  info "Gopher: OK"
else
  fail "Gopher: last non-empty line was '${LAST_LINE}', expected '.' (after 20 attempts)"
fi

step "  (b) GET /healthz"
if "$ENABLE_TLS"; then
  HEALTHZ="$(curl -sf --max-time 10 "https://${PUBLIC_HOSTNAME}/healthz" 2>/dev/null || true)"
  [[ "$HEALTHZ" == "ok" ]] && info "healthz (https): OK" || fail "/healthz returned '${HEALTHZ}' (https)"
  HTTP_STATUS="$(curl -so /dev/null -w '%{http_code}' --max-time 10 "http://${PUBLIC_HOSTNAME}/healthz" 2>/dev/null || true)"
  [[ "$HTTP_STATUS" == "301" || "$HTTP_STATUS" == "302" || "$HTTP_STATUS" == "308" ]] \
    && info "http -> https redirect: OK (${HTTP_STATUS})" \
    || fail "expected http redirect to https, got HTTP ${HTTP_STATUS}"
else
  HEALTHZ="$(curl -sf --max-time 10 "http://${PUBLIC_HOSTNAME}/healthz" 2>/dev/null || true)"
  [[ "$HEALTHZ" == "ok" ]] && info "healthz: OK" || fail "/healthz returned '${HEALTHZ}'"
fi

step "  (c) GET /api/info"
INFO_SCHEME="http"
"$ENABLE_TLS" && INFO_SCHEME="https"
API_INFO="$(curl -sf --max-time 10 "${INFO_SCHEME}://${PUBLIC_HOSTNAME}/api/info" 2>/dev/null || true)"
echo "$API_INFO" | grep -q "\"${PUBLIC_HOSTNAME}\"" || fail "/api/info missing host. Got: ${API_INFO}"
info "api/info gopherHost: OK"
echo "$API_INFO" | grep -q '"gopherPort":70' || fail "/api/info missing gopherPort:70. Got: ${API_INFO}"
info "api/info gopherPort: OK"

echo ""
echo "==> Deploy complete."
echo "    Gopher: ${PUBLIC_HOSTNAME}:70"
echo "    HTTP:   http://${PUBLIC_HOSTNAME}"
echo "    HTTPS:  https://${PUBLIC_HOSTNAME}"
echo "    MCP:    http://${PUBLIC_HOSTNAME}/mcp"
