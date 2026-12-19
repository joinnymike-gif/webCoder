#!/bin/bash
# Production deploy for the Dedirock VPS (/opt/webide), run by GitHub Actions
# over SSH. Tracked in the repo so `git reset --hard` keeps the server copy in
# sync; the re-exec guard makes replacing this file mid-run safe.
set -euo pipefail
cd /opt/webide
if [ "${1:-}" != "--updated" ]; then
  echo "[deploy] fetching origin main"
  git fetch origin main
  git reset --hard origin/main
  exec bash /opt/webide/deploy.sh --updated
fi
# NOTE: do NOT overwrite Caddyfile here. The repo Caddyfile carries
# on_demand_tls for per-tool subdomains (<tool>.mywebide.com); a previous
# version of this script replaced it with an apex+www-only file on every
# deploy, which silently broke all tool subdomains (Cloudflare 525).
# Apex + www come from WEBIDE_DOMAIN in .env (comma-separated).
echo "[deploy] building and restarting"
docker compose up -d --build
# Caddyfile is a single-file bind mount; force-recreate so config updates load.
docker compose up -d --force-recreate caddy
docker image prune -f >/dev/null 2>&1 || true
echo "[deploy] health check"
for i in $(seq 1 30); do
  if docker exec webide-webide-1 node -e "fetch('http://127.0.0.1:47321/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then
    echo "[deploy] healthy after ${i} tries"
    docker compose ps
    exit 0
  fi
  sleep 2
done
echo "[deploy] HEALTH CHECK FAILED"
docker compose logs --tail=100
exit 1
