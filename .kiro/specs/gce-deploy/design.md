# Design: GCE deployment

## Overview

Two scripts in `deploy/gce/` handle the full lifecycle. `deploy.sh` runs on the operator's machine; `install.sh` runs on the VM with `sudo`. Neither script is part of the Node.js build; they are plain Bash.

A test file at `deploy/gce/check.sh` runs without a VM, checking script syntax and dry-run output. It is wired into the Vitest suite via a wrapper test at `deploy/gce/check.test.ts` so `npm test` covers it.

## Directory layout on the VM

```
/opt/gopherhole/
  releases/
    20261128T105300Z/          # one per deploy (UTC ISO timestamp, no colons)
      packages/server/dist/main.js
      apps/web/dist/           # built web client
      bench/results/           # benchmark traces (may be empty)
  current -> releases/20261128T105300Z   # symlink, updated atomically
/etc/gopherhole/
  env                          # EnvironmentFile for systemd; created once, never clobbered
/usr/local/lib/nodejs/node-v26.x.x-linux-x64/   # Node.js binary tree
/usr/local/bin/node -> /usr/local/lib/nodejs/.../bin/node
/usr/local/bin/npm  -> /usr/local/lib/nodejs/.../bin/npm
/etc/systemd/system/gopherhole.service
/etc/nginx/sites-available/gopherhole
/etc/nginx/sites-enabled/gopherhole -> ../sites-available/gopherhole
```

## Decisions

### Reverse proxy: Nginx + Certbot (TLS opt-in)

Caddy is the simplest automatic-TLS option, but it is not in Debian 12's default repos and
requires a third-party apt source. Nginx is in Debian's main repo, well understood, and
Certbot (also in main) handles Let's Encrypt issuance and renewal. The tradeoff is more
configuration text, but it is entirely standard and self-contained.

**TLS is opt-in.** Requesting a Let's Encrypt certificate accepts the CA's subscriber
agreement on the operator's behalf. `install.sh` only does this when it receives `--tls`,
which `deploy.sh` passes through when the operator adds `--tls` to their command. Without
the flag the deployment is plain HTTP on port 80 and prints one line showing the re-run
command to enable HTTPS later.

The nginx template (`nginx-gopherhole.conf`) contains only a port-80 server block that
proxies to the app. It has no `listen 443 ssl` stanza — Nginx refuses that configuration
when no certificate exists, which would cause `nginx -t` to fail before Certbot ever runs.
Certbot's `--nginx` plugin adds the port-443 block itself when invoked with `--tls`.

A `certbot renew` systemd timer (installed by the certbot package on Debian 12) runs twice
daily once TLS is active.

Fallback: if DNS has not propagated when `--tls` is used, Certbot fails. `install.sh`
detects this, prints a warning with the recovery command, and exits successfully. The site
continues on HTTP.

### Port 70 without root: CAP_NET_BIND_SERVICE

The systemd unit runs the process as the `gopherhole` user and grants it only
`CAP_NET_BIND_SERVICE` via `AmbientCapabilities`. This is the standard Linux approach;
no setuid binary or port-forwarding rule is needed.

### Node.js: official binary archive, pinned to a known release

The nodejs.org binary tar.xz for linux-x64, verified against the matching `SHASUMS256.txt`
using `sha256sum`. Installed under `/usr/local/lib/nodejs/`; symlinks in `/usr/local/bin/`
put it on PATH.

The default version is `26.13.1` (the newest 26.x release as of the time of writing),
overridable via the `NODE_VERSION` environment variable. `check.sh` maintains a list of
known 26.x releases and fails if the pinned version is not in that list, catching any
accidental pin to a version that does not exist on nodejs.org.

**libatomic1.** The official Node.js 26 linux-x64 binary links against `libatomic.so.1`.
Debian 12's cloud image does not include it by default. `install.sh` installs `libatomic1`
alongside `curl`, `nginx` and the other required packages. Immediately after unpacking the
Node.js archive, `install.sh` runs `/usr/local/bin/node --version` and exits with a
diagnostic if it fails, so a missing library is caught at install time and not by systemd.

**Service-start verification.** After `systemctl restart`, `install.sh` polls
`systemctl is-active` once per second for up to 30 seconds. If the service does not reach
`active` within that window, the script prints the last 20 journal lines to stderr and exits
non-zero. This surfaces startup failures (wrong binary path, bad env file, port already in
use) immediately rather than leaving the operator to discover them from a monitoring alert.

### Release archive

`deploy.sh` builds, then packs exactly three directory trees into a single tar.gz:
- `packages/server/dist/` (the bundle)
- `apps/web/dist/` (the web client assets)
- `bench/results/` (benchmark traces; created empty if absent)

The archive preserves relative paths. `install.sh` unpacks it into the versioned release
directory and updates the `current` symlink atomically (`ln -sfn`).

### Environment file

`/etc/gopherhole/env` is written by `install.sh` only when it does not already exist,
using a template with the correct `GOPHER_PORT=70`, `PORT=8080`, `GOPHER_PUBLIC_HOST`,
`TRUST_PROXY=true`, and safe defaults for everything else. Subsequent deploys leave it alone.

### Systemd unit hardening

Beyond the required settings (REQ-8), the unit also sets:
- `ProtectSystem=strict` with `ReadWritePaths=/opt/gopherhole` (the server only reads its files)
- `PrivateTmp=true`
- `ProtectHome=true`
- `RestartSec=5`
- `StandardOutput=journal` / `StandardError=journal`

These are well-understood hardening options that do not interfere with the server's operation.
`MemoryMax=768M` leaves ~256 MB for the OS on a 1 GB VM (Node.js with the demo site and
in-memory cache sits well under 200 MB at idle).

### Rollback

To roll back: `sudo ln -sfn /opt/gopherhole/releases/<previous> /opt/gopherhole/current && sudo systemctl restart gopherhole`. The README documents this exactly.

### deploy.sh verification

The three checks use only tools that must be present on the operator's machine:
- Gopher check: `nc` (netcat) with a 10-second timeout. Sends `\r\n`, reads until EOF, checks last non-empty line is `.`.
- HTTP checks: `curl` with a 10-second timeout.

Both are almost certainly installed on any macOS or Linux workstation; the script checks for
them and fails with a clear message if absent.

### Test coverage (REQ-14)

`deploy/gce/check.sh` is a pure-Bash script that:
1. Runs `bash -n deploy.sh install.sh` to syntax-check both scripts.
2. Runs `deploy.sh --dry-run` with dummy arguments and captures stdout.
3. Asserts the dry-run output mentions the three required archive paths.
4. Reads the systemd unit template from `deploy/gce/gopherhole.service` and asserts the
   required directives are present.
5. Reads the Nginx config template and asserts it has `proxy_pass`, a `listen 80` block,
   no `listen 443 ssl` stanza (Certbot adds that), and no unconditional HTTPS redirect.
6. Checks that the pinned Node.js version is in a list of known 26.x releases.
7. Checks that `--agree-tos` only appears inside the `ENABLE_TLS` guard in `install.sh`.

`deploy/gce/check.test.ts` is a Vitest test that spawns `check.sh` and fails if it exits
non-zero. This keeps REQ-14 inside `npm test`.

## Affected files

```
deploy/gce/
  install.sh
  deploy.sh
  gopherhole.service       # systemd unit template (installed verbatim by install.sh)
  nginx-gopherhole.conf    # Nginx server block template
  check.sh                 # offline correctness checks
  check.test.ts            # Vitest wrapper
  README.md
README.md                  # Deployment section updated
```
