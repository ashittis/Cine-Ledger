#!/bin/bash
# Nightly logical backup of the Cine Ledger PostgreSQL (RDS) database to S3.
#
# Setup:
#   1. Fill in the values below (or export them from /etc/environment).
#   2. chmod +x backup-db.sh
#   3. Test once:  ./backup-db.sh
#   4. Schedule via cron (2 AM daily):
#        crontab -e
#        0 2 * * * /home/ubuntu/Cine-Ledger/deploy/backup-db.sh >> /home/ubuntu/backup.log 2>&1
#
# Requires: postgresql-client (pg_dump) and awscli, both configured on the box.
set -euo pipefail

# ---- Configure these -------------------------------------------------------
DB_HOST="REPLACE_RDS_ENDPOINT"      # e.g. cine-ledger-db.xxxx.ap-south-1.rds.amazonaws.com
DB_PORT="5432"
DB_NAME="cine_ledger"
DB_USER="cine_admin"
export PGPASSWORD="REPLACE_RDS_PASSWORD"
S3_BUCKET="cine-ledger-backups"
# ---------------------------------------------------------------------------

STAMP="$(date +%Y-%m-%d_%H-%M)"
FILE="/tmp/cine_ledger_${STAMP}.sql.gz"

echo "[$(date)] Starting backup ${STAMP}..."
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$DB_NAME" | gzip > "$FILE"
aws s3 cp "$FILE" "s3://${S3_BUCKET}/${STAMP}.sql.gz"
rm -f "$FILE"
echo "[$(date)] Backup ${STAMP} uploaded to s3://${S3_BUCKET}/${STAMP}.sql.gz"

# Note: set an S3 lifecycle rule on the bucket to auto-delete objects older
# than 30 days instead of pruning here.
