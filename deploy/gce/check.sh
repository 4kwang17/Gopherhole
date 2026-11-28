#!/usr/bin/env bash
# check.sh -- Offline sanity checks for the GCE deployment scripts.
# Runs without a VM or network. Exit 1 on any failure.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PASS=0
FAIL=0

ok()   { echo "  PASS: $*"; PASS=$((PASS + 1)); }
fail() { echo "  FAIL: $*" >&2; FAIL=$((FAIL + 1)); }

# ---------------------------------------------------------------------------
# 1. bash -n syntax check
# ---------------------------------------------------------------------------
echo "==> Syntax check: bash -n"
if bash -n "${SCRIPT_DIR}/install.sh"; then
  ok "install.sh parses"
else
  fail "install.sh has syntax errors"
fi
if bash -n "${SCRIPT_DIR}/deploy.sh"; then
  ok "deploy.sh parses"
else
  fail "deploy.sh has syntax errors"
fi

# ---------------------------------------------------------------------------
# 2. Node.js version pin is a known 26.x release
# ---------------------------------------------------------------------------
echo "==> Node.js version pin"
# Keep this list updated when new 26.x releases appear.
# Source: https://nodejs.org/dist/index.json
KNOWN_NODE_26_RELEASES=(
  "26.0.0"
  "26.1.0"
  "26.1.1"
  "26.2.0"
  "26.3.0"
  "26.4.0"
  "26.5.0"
  "26.6.0"
  "26.6.1"
  "26.7.0"
  "26.8.0"
  "26.9.0"
  "26.10.0"
  "26.11.0"
  "26.12.0"
  "26.13.0"
  "26.13.1"
)
PINNED_VERSION="$(grep 'NODE_VERSION:-' "${SCRIPT_DIR}/install.sh" | head -1 | sed 's/.*:-\([^}]*\).*/\1/')"
FOUND_VERSION=false
for v in "${KNOWN_NODE_26_RELEASES[@]}"; do
  if [[ "$v" == "$PINNED_VERSION" ]]; then
    FOUND_VERSION=true
    break
  fi
done
if "$FOUND_VERSION"; then
  ok "install.sh pins Node.js ${PINNED_VERSION} (known 26.x release)"
else
  fail "install.sh pins Node.js ${PINNED_VERSION} which is NOT in the known-releases list"
fi

# ---------------------------------------------------------------------------
# 3. deploy.sh --dry-run with dummy arguments (plain HTTP, no --tls)
# ---------------------------------------------------------------------------
echo "==> Dry-run check (no --tls)"
DRY_OUT="$(bash "${SCRIPT_DIR}/deploy.sh" --dry-run my-instance us-central1-a my-project gopher.example.com 2>&1)"
echo "$DRY_OUT" | grep -q "DRY RUN"                             && ok  "dry-run header present"      || fail "dry-run header missing"
echo "$DRY_OUT" | grep -q "packages/server/dist/main.js"        && ok  "archive lists main.js"       || fail "archive listing missing main.js"
echo "$DRY_OUT" | grep -q "apps/web/dist"                       && ok  "archive lists apps/web/dist"  || fail "archive listing missing apps/web/dist"
echo "$DRY_OUT" | grep -q "bench/results"                       && ok  "archive lists bench/results"  || fail "archive listing missing bench/results"
echo "$DRY_OUT" | grep -q "install.sh"                          && ok  "dry-run mentions install.sh"  || fail "dry-run does not mention install.sh"
# Without --tls the install.sh invocation must NOT include --tls
if echo "$DRY_OUT" | grep "install.sh" | grep -q -- "--tls"; then
  fail "dry-run (no --tls) shows --tls in install.sh call"
else
  ok "dry-run (no --tls) does not pass --tls to install.sh"
fi
# Should mention plain HTTP fallback
echo "$DRY_OUT" | grep -q "plain HTTP"                          && ok  "dry-run mentions plain HTTP"  || fail "dry-run does not mention plain HTTP"

# ---------------------------------------------------------------------------
# 4. deploy.sh --dry-run --tls shows --tls in the install.sh invocation
# ---------------------------------------------------------------------------
echo "==> Dry-run check (--tls)"
DRY_TLS_OUT="$(bash "${SCRIPT_DIR}/deploy.sh" --dry-run --tls my-instance us-central1-a my-project gopher.example.com 2>&1)"
if echo "$DRY_TLS_OUT" | grep "install.sh" | grep -q -- "--tls"; then
  ok "dry-run --tls passes --tls to install.sh"
else
  fail "dry-run --tls does not pass --tls to install.sh"
fi
# With --tls, the healthz check should reference https://
if echo "$DRY_TLS_OUT" | grep -q "https://gopher.example.com/healthz"; then
  ok "dry-run --tls references https:// for healthz"
else
  fail "dry-run --tls does not reference https:// for healthz"
fi
# With --tls, there should also be a check that http:// redirects
if echo "$DRY_TLS_OUT" | grep -iq "redirect"; then
  ok "dry-run --tls mentions http redirect check"
else
  fail "dry-run --tls does not mention http redirect check"
fi
# Without --tls, healthz check should reference http:// only
if echo "$DRY_OUT" | grep -q "http://gopher.example.com/healthz"; then
  ok "dry-run (no --tls) references http:// for healthz"
else
  fail "dry-run (no --tls) does not reference http:// for healthz"
fi
# Gopher check output should mention retry
if echo "$DRY_OUT" | grep -iq "retr"; then
  ok "dry-run Gopher check mentions retry"
else
  fail "dry-run Gopher check does not mention retry"
fi

# ---------------------------------------------------------------------------
# 5. deploy.sh --dry-run exits 0
# ---------------------------------------------------------------------------
bash "${SCRIPT_DIR}/deploy.sh" --dry-run my-instance us-central1-a my-project gopher.example.com >/dev/null 2>&1 \
  && ok "deploy.sh --dry-run exits 0" \
  || fail "deploy.sh --dry-run did not exit 0"

# ---------------------------------------------------------------------------
# 6. deploy.sh missing-args exits non-zero with a usage message
# ---------------------------------------------------------------------------
MISSING_ARGS_OUT="$(bash "${SCRIPT_DIR}/deploy.sh" 2>&1 || true)"
if echo "$MISSING_ARGS_OUT" | grep -q "Usage:"; then
  ok "deploy.sh missing-args prints usage"
else
  fail "deploy.sh missing-args did not print usage"
fi

# ---------------------------------------------------------------------------
# 7. Required directives in gopherhole.service
# ---------------------------------------------------------------------------
echo "==> gopherhole.service directives"
SERVICE_FILE="${SCRIPT_DIR}/gopherhole.service"
for directive in \
  "MemoryMax=768M" \
  "AmbientCapabilities=CAP_NET_BIND_SERVICE" \
  "CapabilityBoundingSet=CAP_NET_BIND_SERVICE" \
  "NoNewPrivileges=true" \
  "User=gopherhole" \
  "Restart=on-failure" \
  "EnvironmentFile=/etc/gopherhole/env" \
  "ProtectSystem=strict" \
  "PrivateTmp=true"
do
  grep -q "$directive" "$SERVICE_FILE" \
    && ok "service: $directive" \
    || fail "service missing: $directive"
done

# ---------------------------------------------------------------------------
# 8. nginx-gopherhole.conf: port 80 proxy present, NO listen 443 ssl block
# ---------------------------------------------------------------------------
echo "==> nginx-gopherhole.conf directives"
NGINX_FILE="${SCRIPT_DIR}/nginx-gopherhole.conf"
for directive in \
  "listen 80" \
  "proxy_pass http://127.0.0.1:8080" \
  "PUBLIC_HOSTNAME" \
  "proxy_buffering off"
do
  grep -q "$directive" "$NGINX_FILE" \
    && ok "nginx: $directive" \
    || fail "nginx missing: $directive"
done

# Must NOT contain a bare listen 443 ssl block — Certbot adds that itself.
if grep -q "listen 443" "$NGINX_FILE"; then
  fail "nginx template contains 'listen 443' — Certbot must add this, not the template"
else
  ok "nginx template has no listen 443 block (Certbot adds it)"
fi

# Must NOT contain an unconditional HTTPS redirect.
if grep -q "return 301 https://" "$NGINX_FILE"; then
  fail "nginx template has unconditional HTTPS redirect (breaks HTTP-only mode)"
else
  ok "nginx template has no unconditional HTTPS redirect"
fi

# ---------------------------------------------------------------------------
# 9. install.sh TLS opt-in: certbot only reachable via --tls flag
# ---------------------------------------------------------------------------
echo "==> install.sh TLS opt-in"
INSTALL_FILE="${SCRIPT_DIR}/install.sh"
# The certbot invocation must be guarded by ENABLE_TLS
if grep -q 'certbot' "$INSTALL_FILE"; then
  if grep -B5 'certbot' "$INSTALL_FILE" | grep -q 'ENABLE_TLS'; then
    ok "install.sh: certbot is guarded by ENABLE_TLS"
  else
    fail "install.sh: certbot call does not appear to be guarded by ENABLE_TLS"
  fi
else
  fail "install.sh: certbot not found (expected an opt-in block)"
fi
# --agree-tos must not appear before the ENABLE_TLS guard (unconditional use)
# We check this by confirming --agree-tos only appears after the ENABLE_TLS guard line.
ENABLE_TLS_LINE="$(grep -n '"$ENABLE_TLS"' "$INSTALL_FILE" | grep 'if' | head -1 | cut -d: -f1)"
AGREE_TOS_LINE="$(grep -n -- '--agree-tos' "$INSTALL_FILE" | head -1 | cut -d: -f1)"
if [[ -n "$ENABLE_TLS_LINE" && -n "$AGREE_TOS_LINE" && "$AGREE_TOS_LINE" -gt "$ENABLE_TLS_LINE" ]]; then
  ok "install.sh: --agree-tos is inside the ENABLE_TLS guard"
else
  fail "install.sh: --agree-tos appears outside the ENABLE_TLS guard (line ${AGREE_TOS_LINE:-?} vs guard line ${ENABLE_TLS_LINE:-?})"
fi

# ---------------------------------------------------------------------------
# 10. install.sh content checks
# ---------------------------------------------------------------------------
echo "==> install.sh content checks"
grep -q "awk '{print \$1}'" "$INSTALL_FILE" \
  && ok "install.sh: awk uses single-quoted '{print \$1}'" \
  || fail "install.sh: awk field reference looks broken"

grep -q "set -euo pipefail" "$INSTALL_FILE" \
  && ok "install.sh: set -euo pipefail present" \
  || fail "install.sh: missing set -euo pipefail"

# Change (1): libatomic1 must be in the apt-get install line.
grep -q "libatomic1" "$INSTALL_FILE" \
  && ok "install.sh: libatomic1 present in apt-get install" \
  || fail "install.sh: libatomic1 missing from apt-get install (Node 26 binary requires libatomic.so.1)"

# Change (2): node --version smoke-test must follow the Node.js installation.
# Check that the binary is exercised right after install and that failure exits.
if grep -q '/usr/local/bin/node --version' "$INSTALL_FILE"; then
  ok "install.sh: node --version smoke-test present after installation"
else
  fail "install.sh: missing node --version smoke-test after installation"
fi

# Change (3): service-active wait loop must be present.
if grep -q "is-active.*SERVICE_NAME\|SERVICE_NAME.*is-active" "$INSTALL_FILE"; then
  ok "install.sh: service-active wait loop present"
else
  fail "install.sh: missing service-active wait loop after systemctl restart"
fi
# The wait must have a timeout (we look for the 30-second bound).
grep -q "30" "$INSTALL_FILE" \
  && ok "install.sh: service-active wait references 30-second timeout" \
  || fail "install.sh: service-active wait timeout (30 s) not found"
# On timeout it must dump journal lines before exiting.
grep -q "journalctl" "$INSTALL_FILE" \
  && ok "install.sh: journalctl dump present in service-active timeout path" \
  || fail "install.sh: journalctl dump missing from service-active timeout path"

# ---------------------------------------------------------------------------
# 11. Archive listing step survives a tar with more than 40 entries
#     Reproduces the SIGPIPE / set -o pipefail failure that aborted the first
#     real deploy when bench/results held 141 trace files.
# ---------------------------------------------------------------------------
echo "==> Archive listing with >40 entries (pipefail SIGPIPE regression)"
TMPDIR_ARCHIVE="$(mktemp -d)"
# shellcheck disable=SC2064
trap 'rm -rf "$TMPDIR_ARCHIVE"' RETURN
# Create 50 dummy files in a subdirectory so the archive file is not inside
# the tree being archived (which makes tar warn "file changed as we read it").
TMPDIR_FILES="${TMPDIR_ARCHIVE}/files"
mkdir -p "$TMPDIR_FILES"
for i in $(seq 1 50); do
  touch "${TMPDIR_FILES}/file${i}.txt"
done
TMPARCHIVE="${TMPDIR_ARCHIVE}/test.tar.gz"
tar -czf "$TMPARCHIVE" -C "$TMPDIR_FILES" .
# This is the exact pipeline from deploy.sh; it must not exit non-zero.
if { tar -tzf "$TMPARCHIVE" || true; } | head -40 | grep -q '\.'; then
  ok "archive listing (>40 entries) completes without pipefail abort"
else
  fail "archive listing (>40 entries) produced no output or failed"
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------
echo ""
echo "Results: ${PASS} passed, ${FAIL} failed."
if [[ $FAIL -gt 0 ]]; then
  exit 1
fi
