#!/usr/bin/env bash
# rollback.sh — restores the most recent backup made by backup.sh.
#
# Use this if anything looks wrong after the migration. Restores all 5
# source files plus ideas.db (if it was backed up). Does NOT restart Flask
# for you — restart it yourself after the rollback completes.
#
# Usage:
#   bash rollback.sh
#   bash rollback.sh /home/marcie/automation-ideas-dashboard
#   bash rollback.sh /home/marcie/automation-ideas-dashboard /path/to/specific/backup
set -euo pipefail

APP_DIR="${1:-/home/marcie/automation-ideas-dashboard}"
EXPLICIT_BACKUP="${2:-}"

if [ -n "$EXPLICIT_BACKUP" ]; then
  BACKUP_DIR="$EXPLICIT_BACKUP"
else
  if [ ! -f "$APP_DIR/_backups/.latest" ]; then
    echo "ERROR: no backup record at $APP_DIR/_backups/.latest" >&2
    echo "Available backups:" >&2
    ls -1 "$APP_DIR/_backups" 2>/dev/null | grep -v '^\.' >&2 || true
    exit 1
  fi
  BACKUP_DIR=$(cat "$APP_DIR/_backups/.latest")
fi

if [ ! -d "$BACKUP_DIR" ]; then
  echo "ERROR: backup directory missing: $BACKUP_DIR" >&2
  exit 1
fi

echo "Rolling back from: $BACKUP_DIR"
echo "Target:           $APP_DIR"
echo

cd "$APP_DIR"

for rel in app.py static/shared.js static/board.js static/dashboard.js static/styles.css; do
  if [ -f "$BACKUP_DIR/$rel" ]; then
    cp -p "$BACKUP_DIR/$rel" "$rel"
    echo "  restored: $rel"
  fi
done

if [ -f "$BACKUP_DIR/ideas.db" ]; then
  read -r -p "Also restore ideas.db from backup? [y/N] " yn
  case "$yn" in
    [Yy]*)
      cp -p "$BACKUP_DIR/ideas.db" ideas.db
      echo "  restored: ideas.db"
      ;;
    *)
      echo "  skipped: ideas.db (current DB kept)"
      ;;
  esac
fi

echo
echo "Rollback complete. Restart Flask to pick up the restored files."
