# Requirements: GCE deployment

## User stories

1. **As an operator**, I want `deploy.sh` to build the project, pack exactly the files the server needs, copy them to the VM and run `install.sh`, so I can deploy a new release from my workstation with one command.

2. **As an operator**, I want `install.sh` to be idempotent (safe to run more than once), so I can re-run it after a configuration change without breaking a running service.

3. **As an operator**, I want Node.js 26 to be installed from the official nodejs.org binary archive with its SHA-256 checksum verified, so the installation is not silently corrupted.

4. **As an operator**, I want the server to run as a dedicated unprivileged system user (not root), so a compromised process cannot modify system files.

5. **As an operator**, I want the server to listen on Gopher port 70 without running as root, so the service uses the standard port on a plain VM.

6. **As an operator**, I want releases deployed into versioned directories (`/opt/gopherhole/releases/<timestamp>`) with a `current` symlink, so I can roll back to the previous release by pointing the symlink back.

7. **As an operator**, I want an environment file at `/etc/gopherhole/env` created once (never overwritten), so I can edit it without losing changes on the next deploy.

8. **As an operator**, I want a systemd service unit that restarts on failure, enforces a memory limit appropriate for a 1 GB VM (768 MB), and uses `AmbientCapabilities=CAP_NET_BIND_SERVICE` to let the unprivileged process bind port 70, so the service is robust and hardened.

9. **As an operator**, I want a reverse proxy in front of the HTTP port that serves plain HTTP on port 80 by default, and that can be upgraded to terminate TLS on port 443 by running `deploy.sh --tls`, so the web client and MCP endpoint are reachable over HTTPS without manual certificate management, but a plain-HTTP deployment works without any DNS requirement.

10. **As an operator**, I want `deploy.sh` to verify the deployment from my local machine by: (a) sending a raw Gopher request on port 70 and checking the response ends with a `.` line; (b) `GET /healthz` returning `ok`; (c) `GET /api/info` returning JSON that includes the correct public Gopher host and port 70, so I know the service is live before the script exits.

11. **As an operator**, I want `deploy.sh --dry-run` to print every step it would take (the archive contents, the commands it would run, the checks it would perform) without actually doing anything, so I can review a deploy before committing to it.

12. **As an operator**, I want all required inputs (instance name, zone, GCP project, public hostname) taken from named environment variables or positional arguments, with nothing project-specific hard-coded in the scripts, so anyone can use them against their own VM.

13. **As an operator**, I want `deploy/gce/README.md` to document the exact commands, the directory layout on the VM, how to view logs, how to roll back, and how to remove the installation completely.

14. **As a CI check**, I want `bash -n` syntax checking of both scripts, and a test (runnable without a VM or network) that verifies `deploy.sh --dry-run` output lists the required files, that the systemd unit and proxy config contain the required settings, that the pinned Node.js version is a known 26.x release, that the nginx template has no `listen 443` block, and that Certbot is only reachable through the `--tls` flag.

15. **As an operator**, I want `install.sh` to install `libatomic1` alongside the other Debian packages, smoke-test the installed Node.js binary immediately after installation and fail with a clear message if it does not run, and wait up to 30 seconds for the service to reach the `active` state after a restart — printing the last 20 journal lines and exiting non-zero if it does not — so that missing shared-library errors and failed starts are caught at deploy time, not silently left for systemd to retry.

## EARS acceptance criteria

- **REQ-1** When `deploy.sh` is invoked with valid arguments, the server on the VM is reachable on ports 70, 80 and 443 within 60 seconds of the script completing.
- **REQ-2** When `install.sh` is run twice in succession, the second run exits 0 and the service state is identical to after the first run.
- **REQ-3** When `install.sh` runs on a fresh Debian 12 VM, Node.js at the version it downloads has a SHA-256 that matches the entry in the official `SHASUMS256.txt`; if they differ, the script exits non-zero and does not install Node.js.
- **REQ-4** The `gopherhole` system user's login shell is `/usr/sbin/nologin` and its home directory is `/opt/gopherhole`.
- **REQ-5** The Gopher daemon binds port 70 and the server process is owned by the `gopherhole` user, confirmed by `ss -tlnp` and `ps aux`.
- **REQ-6** Each release lands in `/opt/gopherhole/releases/<timestamp>` and `/opt/gopherhole/current` is a symlink to it.
- **REQ-7** `/etc/gopherhole/env` exists after the first `install.sh` run and is not modified by subsequent runs.
- **REQ-8** The systemd unit file sets `MemoryMax=768M`, `AmbientCapabilities=CAP_NET_BIND_SERVICE`, `CapabilityBoundingSet=CAP_NET_BIND_SERVICE`, `NoNewPrivileges=true`, `User=gopherhole`, and `Restart=on-failure`.
- **REQ-9** When `deploy.sh --tls` is used, HTTPS is served on port 443 with a valid certificate for the public hostname after Certbot succeeds; if Certbot fails, the service continues on plain HTTP and prints a recovery command. Without `--tls`, the deployment is plain HTTP on port 80 and no certificate agreement is made on the operator's behalf. Certificate renewal is automatic once TLS is enabled.
- **REQ-10** `deploy.sh` exits non-zero if any verification check fails, printing which check failed and why.
- **REQ-11** `deploy.sh --dry-run` exits 0, makes no network calls, writes nothing to the VM, and prints a human-readable plan including the archive file list.
- **REQ-12** `deploy.sh` accepts `GCE_INSTANCE`, `GCE_ZONE`, `GCE_PROJECT`, and `PUBLIC_HOSTNAME` as environment variables; positional arguments `$1–$4` override them; the script exits with a usage message if any required value is absent.
- **REQ-13** `deploy/gce/README.md` contains sections: Prerequisites, Deploy, Logs, Rollback, Remove.
- **REQ-14** Running `npm test` (or the designated check script) without a VM exercises syntax checking and dry-run output validation, verifies the pinned Node.js version is a known 26.x release, verifies the nginx template has no `listen 443` block, and verifies that Certbot is only invoked when `--tls` is passed. All checks pass.
- **REQ-15** `install.sh` installs `libatomic1` as part of the initial `apt-get install` call. After installing the Node.js binary, it runs `/usr/local/bin/node --version` and exits non-zero with a diagnostic message if the binary does not execute. After `systemctl restart`, it polls `systemctl is-active` once per second for up to 30 seconds; if the service does not reach `active` within that window, it prints the last 20 journal lines to stderr and exits non-zero.
