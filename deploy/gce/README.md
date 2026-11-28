# Deploying Gopherhole to Google Compute Engine

This directory contains the scripts and configuration needed to run Gopherhole on a Debian 12 GCE VM. The scripts are idempotent: re-running them after a configuration change is safe.

> **Status:** these scripts have not yet been run against a real VM. They are tested offline (syntax checking, dry-run output) but the first real deployment may need adjustments.

---

## Prerequisites

On your workstation:

- `gcloud` CLI, authenticated (`gcloud auth login`) with access to the target project.
- `nc` (netcat), `curl`, `tar` — present on most Linux and macOS systems.
- Node.js 26 and npm (for the build step).

On the GCE VM:

- A fresh Debian 12 instance with a public IP.
- Ports 70 (Gopher) and 80 (HTTP) open in the firewall. Add port 443 if you will use `--tls`.

Minimum machine type: **e2-small** (1 vCPU, 2 GB RAM). The service is capped at 768 MB; Nginx and the OS use the remainder.

---

## Deploy

### Plain HTTP (default)

```sh
bash deploy/gce/deploy.sh \
  my-instance \
  us-central1-a \
  my-gcp-project \
  gopher.example.com
```

Or export the values as environment variables:

```sh
export GCE_INSTANCE=my-instance
export GCE_ZONE=us-central1-a
export GCE_PROJECT=my-gcp-project
export PUBLIC_HOSTNAME=gopher.example.com
bash deploy/gce/deploy.sh
```

This deploys over plain HTTP on port 80. No certificate is requested and no subscriber agreement is accepted on your behalf.

### HTTPS with Let's Encrypt (`--tls`)

Add `--tls` once your DNS A record is pointing at the VM:

```sh
bash deploy/gce/deploy.sh --tls my-instance us-central1-a my-gcp-project gopher.example.com
```

This passes `--tls` to `install.sh`, which runs Certbot with `--agree-tos` and `--register-unsafely-without-email`. **By passing `--tls` you are accepting the [Let's Encrypt Subscriber Agreement](https://letsencrypt.org/repository/) on behalf of this deployment.** If Certbot fails (DNS not yet propagated), a warning is printed and the site continues on HTTP; re-run with `--tls` after DNS is correct.

### Dry run

```sh
bash deploy/gce/deploy.sh --dry-run [--tls] my-instance us-central1-a my-gcp-project gopher.example.com
```

Prints every step without touching the VM.

### What the scripts do

`deploy.sh`:

1. Runs `npm run build` locally.
2. Packs `packages/server/dist/`, `apps/web/dist/` and `bench/results/` into a `.tar.gz`.
3. Copies the archive and the scripts in this directory to `/tmp/gopherhole-deploy/` on the VM.
4. Runs `install.sh` on the VM as root (with `--tls` if you passed it).
5. Verifies the deployment: Gopher on port 70 (retrying for up to 20 seconds so the daemon has time to start), `GET /healthz` (over HTTPS when `--tls` was used, plain HTTP otherwise; also confirms that plain HTTP redirects to HTTPS when TLS is active), `GET /api/info`.

`install.sh` on the VM:

- Installs Nginx, `python3-certbot-nginx`, and `libatomic1` via apt (`libatomic1` is required by the Node.js 26 binary on Debian 12 cloud images).
- Downloads Node.js 26.13.1 from nodejs.org, verifies its SHA-256 (override with `NODE_VERSION=x.y.z`), and smoke-tests the binary with `node --version` — exits with a diagnostic if it does not run.
- Creates the `gopherhole` system user.
- Unpacks the release into `/opt/gopherhole/releases/<timestamp>/` and updates the `current` symlink.
- Writes `/etc/gopherhole/env` **once** (never overwrites it on subsequent runs).
- Installs and starts the `gopherhole` systemd service, then waits up to 30 seconds for it to reach `active`; prints the last 20 journal lines and exits non-zero if it does not.
- Configures Nginx to proxy port 80 to the app.
- When `--tls`: runs Certbot, which adds a port-443 block and rewrites port 80 to redirect to HTTPS.

### VM directory layout

```
/opt/gopherhole/
  releases/
    20260101T120000Z/   ← first release
    20260102T090000Z/   ← second release
  current -> releases/20260102T090000Z/   ← symlink updated on each deploy
/etc/gopherhole/
  env                   ← operator-editable; never overwritten by install.sh
/etc/systemd/system/
  gopherhole.service
/etc/nginx/sites-available/
  gopherhole            ← written from nginx-gopherhole.conf by install.sh
/etc/nginx/sites-enabled/
  gopherhole -> ../sites-available/gopherhole
```

---

## Environment variables

`/etc/gopherhole/env` is created on the first deploy and never overwritten. Edit it on the VM to change runtime settings:

```sh
sudo nano /etc/gopherhole/env
sudo systemctl restart gopherhole
```

See `.env.example` in the repository root for all available variables.

---

## Logs

```sh
# Follow live logs
gcloud compute ssh my-instance --zone us-central1-a -- journalctl -u gopherhole -f

# Last 100 lines
gcloud compute ssh my-instance --zone us-central1-a -- journalctl -u gopherhole -n 100
```

---

## Rollback

Each deploy lands in a versioned directory. To roll back:

```sh
gcloud compute ssh my-instance --zone us-central1-a -- \
  sudo ln -sfn /opt/gopherhole/releases/<previous-timestamp> /opt/gopherhole/current
gcloud compute ssh my-instance --zone us-central1-a -- \
  sudo systemctl restart gopherhole
```

List available releases:

```sh
gcloud compute ssh my-instance --zone us-central1-a -- ls /opt/gopherhole/releases/
```

---

## Remove

To stop the service and remove all Gopherhole files:

```sh
gcloud compute ssh my-instance --zone us-central1-a -- bash -s <<'EOF'
sudo systemctl stop gopherhole
sudo systemctl disable gopherhole
sudo rm -f /etc/systemd/system/gopherhole.service
sudo systemctl daemon-reload
sudo rm -rf /opt/gopherhole /etc/gopherhole
sudo rm -f /etc/nginx/sites-enabled/gopherhole /etc/nginx/sites-available/gopherhole
sudo systemctl reload nginx
EOF
```

This does not remove Node.js, Nginx, or Certbot.
