# Tasks: GCE deployment

- [x] **1. Create `deploy/gce/` directory structure**
  - Create the directory. Add placeholder `.gitkeep` if needed.

- [x] **2. Write `deploy/gce/gopherhole.service`**
  - systemd unit with all required hardening directives (REQ-8).
  - `ExecStart` runs `/usr/local/bin/node /opt/gopherhole/current/packages/server/dist/main.js`.
  - `EnvironmentFile=/etc/gopherhole/env`.

- [x] **3. Write `deploy/gce/nginx-gopherhole.conf`**
  - HTTP server block on port 80 only: proxies to the app.
  - No `listen 443 ssl` block — Certbot's `--nginx` plugin adds it when `--tls` is used.
  - No unconditional HTTPS redirect in the template.

- [x] **4. Write `deploy/gce/install.sh`**
  - `set -euo pipefail`; must be run with sudo.
  - `--tls` flag: runs Certbot with `--agree-tos` only when this flag is present; without it, deploys plain HTTP and prints the re-run command to enable HTTPS later.
  - Install required Debian packages (curl, xz-utils, nginx, python3-certbot-nginx).
  - `NODE_VERSION` defaults to `26.13.1` (newest 26.x release); overridable via env var. Install from nodejs.org; verify SHA-256.
  - Create system user `gopherhole` if it does not exist.
  - Create `/opt/gopherhole/releases/` and `/etc/gopherhole/`.
  - Unpack the release archive into a timestamped release directory; update `current` symlink atomically.
  - Write `/etc/gopherhole/env` only if absent.
  - Install the systemd unit; `systemctl daemon-reload`, enable and restart.
  - Install the Nginx config; test with `nginx -t`; reload Nginx.
  - When `--tls`: attempt `certbot --nginx`; on failure, print a warning and continue.

- [x] **5. Write `deploy/gce/deploy.sh`**
  - Accept args/env: `GCE_INSTANCE`, `GCE_ZONE`, `GCE_PROJECT`, `PUBLIC_HOSTNAME`.
  - `--dry-run` flag: print plan and exit 0 (shows whether `--tls` is active).
  - `--tls` flag: passed through to `install.sh` to opt in to Certbot.
  - Build with `npm run build`.
  - Create `bench/results` if absent.
  - Pack archive: `packages/server/dist/`, `apps/web/dist/`, `bench/results/`.
  - Copy archive and `install.sh` to VM with `gcloud compute scp`.
  - Run `install.sh` on VM via `gcloud compute ssh`.
  - Verify: Gopher root menu ends with `.`; `/healthz` returns `ok`; `/api/info` has correct host.
  - Fail loudly on first error.

- [x] **6. Write `deploy/gce/check.sh`**
  - `bash -n` on both scripts.
  - Dry-run with dummy args (with and without `--tls`); assert archive paths in output.
  - Assert the pinned Node.js version is in the known 26.x release list.
  - Assert required directives in `gopherhole.service`.
  - Assert nginx template has `listen 80`, no `listen 443`, no unconditional HTTPS redirect.
  - Assert Certbot is guarded by `ENABLE_TLS` and `--agree-tos` appears only after the guard.

- [x] **7. Write `deploy/gce/check.test.ts`**
  - Vitest test that spawns `check.sh` and asserts exit code 0.
  - No network, no VM.

- [x] **8. Write `deploy/gce/README.md`**
  - Prerequisites, Deploy, Logs, Rollback, Remove sections.

- [x] **9. Update the top-level `README.md` Deployment section**
  - Describe the GCE path in a few lines.
  - State plainly that it is untested until the first real deployment succeeds.

- [x] **10. Run `npm test`, `npm run typecheck`, `npm run build` and confirm all pass.**

- [x] **11. Fix libatomic1 and service-start reliability (REQ-15)**
  - Add `libatomic1` to the `apt-get install` line in `install.sh` (Node.js 26 binary requires it on Debian 12 cloud images).
  - After the Node.js install step, run `node --version` and exit with a clear message if it fails.
  - After `systemctl restart`, poll `systemctl is-active` for up to 30 seconds; on timeout, print the last 20 journal lines and exit non-zero.
  - Add matching sub-checks to `check.sh` (checks 10b–10e).
  - Update `requirements.md` and `tasks.md` in this spec.

## Follow-up fixes

- [x] F3. `deploy.sh` Gopher port check: retry the `nc` probe for up to 20 seconds (1-second sleep between attempts) before reporting failure, so a fresh daemon has time to start listening. Update the dry-run plan output and add a `check.sh` assertion that the retry is mentioned.
- [x] F4. `deploy.sh` with `--tls`: check `https://<hostname>/healthz` (not `http://`), and also confirm that `http://` returns a 3xx redirect. Update the dry-run plan output, add `check.sh` assertions for the https URL and the redirect mention, and update `deploy/gce/README.md` step 5 description.

