#!/bin/bash
# Au Village · database backup. Run every night from cron (see DEPLOY.md); keeps 14 days.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p backups
f="backups/auvillage-$(date +%Y%m%d-%H%M).sql.gz"
trap 'rm -f "$f.tmp"' EXIT
docker compose exec -T db pg_dump -U auvillage --clean --if-exists auvillage | gzip > "$f.tmp"
# a failed or empty dump is never published as a backup (the old ones are kept)
gzip -t "$f.tmp"
[ "$(gzip -dc "$f.tmp" 2>/dev/null | head -c 1000 | wc -c)" -gt 100 ] || { echo "backup failed: empty dump" >&2; rm -f "$f.tmp"; exit 1; }
mv "$f.tmp" "$f"
find backups -name 'auvillage-*.sql.gz' -mtime +14 -delete
echo "backup written: $f"
