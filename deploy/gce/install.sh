#!/usr/bin/env bash
# install.sh -- Run on the GCE VM with sudo. Idempotent: safe to run more than once.
#
# Usage: sudo bash install.sh [--tls] <archive.tar.gz> <public_hostname>
#
#   --tls           Request a TLS certificate from Let's Encrypt via Certbot.
#                   Omit for a plain-HTTP deployment (default). Re-run with
#                   --tls after DNS has propagated to enable HTTPS.
#   $1 (or $2)      Release archive produced by deploy.sh
#   $2 (or $3)      Public hostname, e.g. gopher.example.com
#
# NODE_VERSION env var overrides the default Node.js version.
set -euo pipefail

ENABLE_TLS=false
POSITIONAL=()
for arg in "$@"; do
  case "$arg" in
    --tls) ENABLE_TLS=true ;;
    *)     POSITIONAL+=("$arg") ;;
  esac
done

NODE_VERSION="${NODE_VERSION:-26.13.1}"
NODE_ARCH="linux-x64"
NODE_TARBALL="node-v${NODE_VERSION}-${NODE_ARCH}.tar.xz"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}/${NODE_TARBALL}"
NODE_SHASUMS_URL="https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"
NODE_INSTALL_ROOT="/usr/local/lib/nodejs"
NODE_DIR="${NODE_INSTALL_ROOT}/node-v${NODE_VERSION}-${NODE_ARCH}"
APP_USER="gopherhole"
APP_HOME="/opt/gopherhole"
RELEASES_DIR="${APP_HOME}/releases"
CURRENT_LINK="${APP_HOME}/current"
ENV_FILE="/etc/gopherhole/env"
SERVICE_NAME="gopherhole"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
NGINX_AVAILABLE="/etc/nginx/sites-available/${SERVICE_NAME}"
NGINX_ENABLED="/etc/nginx/sites-enabled/${SERVICE_NAME}"
# shellcheck disable=SC2164
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ARCHIVE="${POSITIONAL[0]:-}"
PUBLIC_HOSTNAME="${POSITIONAL[1]:-}"

if [[ -z "$ARCHIVE" || -z "$PUBLIC_HOSTNAME" ]]; then
  echo "Usage: sudo bash install.sh [--tls] <archive.tar.gz> <public_hostname>" >&2
  exit 1
fi
if [[ ! -f "$ARCHIVE" ]]; then
  echo "install.sh: archive not found: $ARCHIVE" >&2
  exit 1
fi
echo "==> install.sh: deploying to $PUBLIC_HOSTNAME"

# ---------------------------------------------------------------------------
# 1. Install system packages
# ---------------------------------------------------------------------------
echo "==> Updating apt and installing packages..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl xz-utils nginx python3-certbot-nginx libatomic1

# ---------------------------------------------------------------------------
# 2. Install Node.js from the official binary archive
# ---------------------------------------------------------------------------
install_node() {
  echo "==> Installing Node.js ${NODE_VERSION}..."
  local tmpdir
  tmpdir="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap 'rm -rf "$tmpdir"' RETURN
  curl -fsSL "$NODE_URL"         -o "${tmpdir}/${NODE_TARBALL}"
  curl -fsSL "$NODE_SHASUMS_URL" -o "${tmpdir}/SHASUMS256.txt"
  local expected actual
  expected="$(grep -- "${NODE_TARBALL}" "${tmpdir}/SHASUMS256.txt" | awk '{print $1}')"
  actual="$(sha256sum "${tmpdir}/${NODE_TARBALL}" | awk '{print $1}')"
  if [[ -z "$expected" ]]; then
    echo "install.sh: ${NODE_TARBALL} not found in SHASUMS256.txt" >&2
    exit 1
  fi
  if [[ "$expected" != "$actual" ]]; then
    echo "install.sh: SHA-256 mismatch for ${NODE_TARBALL}" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    exit 1
  fi
  echo "==> SHA-256 verified."
  mkdir -p "$NODE_INSTALL_ROOT"
  tar -xJf "${tmpdir}/${NODE_TARBALL}" -C "$NODE_INSTALL_ROOT"
  ln -sfn "${NODE_DIR}/bin/node" /usr/local/bin/node
  ln -sfn "${NODE_DIR}/bin/npm"  /usr/local/bin/npm
  echo "==> Node.js ${NODE_VERSION} installed."
  # Verify the binary runs (catches missing shared libraries such as libatomic.so.1).
  if ! /usr/local/bin/node --version >/dev/null 2>&1; then
    echo "install.sh: /usr/local/bin/node does not run after installation." >&2
    echo "  Try: ldd /usr/local/lib/nodejs/node-v${NODE_VERSION}-${NODE_ARCH}/bin/node" >&2
    exit 1
  fi
}

if /usr/local/bin/node --version 2>/dev/null | grep -q "^v${NODE_VERSION}$"; then
  echo "==> Node.js ${NODE_VERSION} already installed, skipping."
else
  install_node
fi

# ---------------------------------------------------------------------------
# 3. Create the system user
# ---------------------------------------------------------------------------
if ! id -u "$APP_USER" >/dev/null 2>&1; then
  echo "==> Creating system user gopherhole..."
  useradd --system --shell /usr/sbin/nologin --home-dir "$APP_HOME" --create-home "$APP_USER"
else
  echo "==> User gopherhole already exists, skipping."
fi

# ---------------------------------------------------------------------------
# 4. Unpack release archive into a versioned directory
# ---------------------------------------------------------------------------
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RELEASE_DIR="${RELEASES_DIR}/${TIMESTAMP}"
echo "==> Unpacking release into ${RELEASE_DIR}..."
mkdir -p "$RELEASE_DIR"
tar -xzf "$ARCHIVE" -C "$RELEASE_DIR"
chown -R "${APP_USER}:${APP_USER}" "$RELEASE_DIR"

# ---------------------------------------------------------------------------
# 5. Update the current symlink atomically
# ---------------------------------------------------------------------------
echo "==> Updating current -> ${RELEASE_DIR}..."
ln -sfn "$RELEASE_DIR" "$CURRENT_LINK"
chown -h "${APP_USER}:${APP_USER}" "$CURRENT_LINK"

# ---------------------------------------------------------------------------
# 6. Write /etc/gopherhole/env only if it does not exist
# ---------------------------------------------------------------------------
mkdir -p /etc/gopherhole
if [[ ! -f "$ENV_FILE" ]]; then
  echo "==> Writing ${ENV_FILE} (first-time only)..."
  {
    echo "# Gopherhole environment. Created once; never overwritten by install.sh."
    echo "# Restart the service after changes: sudo systemctl restart gopherhole"
    echo "# See .env.example in the repository for all available variables."
    echo ""
    echo "GOPHER_PORT=70"
    echo "PORT=8080"
    echo "GOPHER_PUBLIC_HOST=${PUBLIC_HOSTNAME}"
    echo "GOPHER_PUBLIC_PORT=70"
    echo ""
    echo "# Take the real client IP from X-Forwarded-For set by Nginx."
    echo "TRUST_PROXY=true"
    echo ""
    echo "# Leave blank to use the default allowlist from product.md."
    echo "# ALLOWED_HOSTS="
    echo ""
    echo "# Repository URL in the User-Agent (never put an email address here)."
    echo "# REPO_URL=https://github.com/example/gopherhole"
  } > "$ENV_FILE"
  chmod 640 "$ENV_FILE"
  chown "root:${APP_USER}" "$ENV_FILE"
else
  echo "==> ${ENV_FILE} already exists, leaving it alone."
fi

# ---------------------------------------------------------------------------
# 7. Install and enable the systemd unit
# ---------------------------------------------------------------------------
echo "==> Installing systemd unit..."
cp "${SCRIPT_DIR}/gopherhole.service" "$SERVICE_FILE"
chmod 644 "$SERVICE_FILE"
systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"
echo "==> Waiting for service to reach 'active' state (up to 30 seconds)..."
for i in $(seq 1 30); do
  STATE="$(systemctl is-active "$SERVICE_NAME" 2>/dev/null || true)"
  if [[ "$STATE" == "active" ]]; then
    echo "==> Service is active."
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "install.sh: service did not become active within 30 seconds (state: ${STATE})." >&2
    echo "Last 20 journal lines:" >&2
    journalctl -u "$SERVICE_NAME" -n 20 --no-pager >&2 || true
    exit 1
  fi
  sleep 1
done

# ---------------------------------------------------------------------------
# 8. Configure Nginx
# ---------------------------------------------------------------------------
echo "==> Configuring Nginx..."
sed "s/PUBLIC_HOSTNAME/${PUBLIC_HOSTNAME}/g" "${SCRIPT_DIR}/nginx-gopherhole.conf" > "$NGINX_AVAILABLE"
chmod 644 "$NGINX_AVAILABLE"
if [[ ! -L "$NGINX_ENABLED" ]]; then
  ln -s "$NGINX_AVAILABLE" "$NGINX_ENABLED"
fi
if [[ -L /etc/nginx/sites-enabled/default ]]; then
  rm /etc/nginx/sites-enabled/default
fi
nginx -t
systemctl reload nginx
echo "==> Nginx configured."

# ---------------------------------------------------------------------------
# 9. Obtain a TLS certificate with Certbot (only when --tls was given)
# ---------------------------------------------------------------------------
if "$ENABLE_TLS"; then
  echo "==> Requesting TLS certificate for ${PUBLIC_HOSTNAME}..."
  certbot_flags=(--nginx --non-interactive --agree-tos --register-unsafely-without-email -d "${PUBLIC_HOSTNAME}")
  if certbot "${certbot_flags[@]}"; then
    echo "==> TLS certificate installed. HTTPS is active."
  else
    echo "" >&2
    echo "WARNING: Certbot could not obtain a certificate for ${PUBLIC_HOSTNAME}." >&2
    echo "  Likely cause: DNS has not propagated, or the hostname does not resolve to" >&2
    echo "  this machine's public IP. The service is running over plain HTTP on port 80." >&2
    echo "  Re-run with --tls after DNS is correct:  sudo bash install.sh --tls <archive> ${PUBLIC_HOSTNAME}" >&2
    echo "" >&2
  fi
else
  echo "==> TLS not requested. Site is served over plain HTTP on port 80."
  echo "    To enable HTTPS later, re-run install.sh with --tls:"
  echo "      sudo bash ${SCRIPT_DIR}/install.sh --tls <archive> ${PUBLIC_HOSTNAME}"
fi

# ---------------------------------------------------------------------------
# 10. Report
# ---------------------------------------------------------------------------
echo ""
echo "==> Deployment complete."
echo "    Release:  ${RELEASE_DIR}"
echo "    Current:  $(readlink -f $CURRENT_LINK)"
echo "    Service:  $(systemctl is-active $SERVICE_NAME)"
echo "    Nginx:    $(systemctl is-active nginx)"
echo "    Gopher:   ${PUBLIC_HOSTNAME}:70"
echo "    HTTP:     http://${PUBLIC_HOSTNAME}"
echo "    HTTPS:    https://${PUBLIC_HOSTNAME}  (if Certbot succeeded)"
echo "    Logs:     journalctl -u ${SERVICE_NAME} -f"
echo "    Rollback: sudo ln -sfn /opt/gopherhole/releases/<previous> /opt/gopherhole/current"
echo "              sudo systemctl restart ${SERVICE_NAME}"
