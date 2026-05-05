#!/usr/bin/env bash
# backup.sh — runs on megaman BEFORE copying the new files.
#
# Creates a timestamped backup of:
#   - ideas.db
#   - app.py
#   - static/shared.js
#   - static/board.js
#   - static/dashboard.js
#   - static/styles.css
#
# Backups land in $APP_DIR/_backups/<timestamp>/ and the latest path is
# recorded in $APP_DIR/_backups/.latest so rollback.sh can find it.
#
# Usage:
#   bash backup.sh                              # uses default app dir
#   bash backup.sh /home/marcie/automation-ideas-dashboard
set -euo pipefail

APP_DIR="${1:-/home/marcie/automation-ideas-dashboard}"

if [ ! -d "$APP_DIR" ]; then
  echo "ERROR: $APP_DIR does not exist." >&2
  exit 1
fi
if [ ! -f "$APP_DIR/app.py" ]; then
  echo "ERROR: $APP_DIR/app.py not found — wrong directory?" >&2
  exit 1
fi

TS=$(date +%Y%m%d-%H%M%S)
BACKUP_DIR="$APP_DIR/_backups/$TS"

mkdir -p "$BACKUP_DIR/static"
cd "$APP_DIR"

# Database — most important to preserve
if [ -f ideas.db ]; then
  cp -p ideas.db "$BACKUP_DIR/ideas.db"
  echo "  backed up: ideas.db"
else
  echo "  note: no ideas.db yet (fresh install?)"
fi

# Source files
for rel in app.py static/shared.js static/board.js static/dashboard.js static/styles.css; do
  if [ -f "$rel" ]; then
    cp -p "$rel" "$BACKUP_DIR/$rel"
    echo "  backed up: $rel"
  else
    echo "  WARNING: $rel not found in $APP_DIR — skipping"
  fi
done

# Record the latest backup path for rollback.sh
echo "$BACKUP_DIR" > "$APP_DIR/_backups/.latest"

echo
echo "Backup complete:"
echo "  $BACKUP_DIR"
echo
echo "Next: copy the 5 modified files from T:\\…\\automation-ideas-dashboard\\"
echo "into Y:\\automation-ideas-dashboard\\ (overwriting). Then restart Flask"
echo "and run verify.sh."
