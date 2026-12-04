#!/bin/sh
# Au Village · database backup. Run every night from cron (see DEPLOY.md); keeps 14 days.
set -eu
cd "$(dirname "$0")"
mkdir -p backups
f="backups/auvillage-$(date +%Y%m%d-%H%M).sql.gz"
docker compose exec -T db pg_dump -U auvillage --clean --if-exists auvillage | gzip > "$f.tmp"
mv "$f.tmp" "$f"
find backups -name 'auvillage-*.sql.gz' -mtime +14 -delete
echo "backup written: $f"
