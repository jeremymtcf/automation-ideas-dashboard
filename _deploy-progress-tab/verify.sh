#!/usr/bin/env bash
# verify.sh — runs on megaman AFTER you've copied the new files.
#
# Confirms that the new code actually landed by grepping for distinctive
# strings introduced by this migration. Fast sanity check — does not
# guarantee the app runs, only that the file copy completed.
#
# Usage:
#   bash verify.sh
#   bash verify.sh /home/marcie/automation-ideas-dashboard
set -euo pipefail

APP_DIR="${1:-/home/marcie/automation-ideas-dashboard}"
cd "$APP_DIR"

PASS=0
FAIL=0

check() {
  local label="$1" file="$2" needle="$3"
  if [ ! -f "$file" ]; then
    echo "  FAIL  [$label] file missing: $file"
    FAIL=$((FAIL+1))
    return
  fi
  if grep -q -- "$needle" "$file"; then
    echo "  ok    [$label] $file contains \"$needle\""
    PASS=$((PASS+1))
  else
    echo "  FAIL  [$label] $file is missing the new code (\"$needle\" not found)"
    FAIL=$((FAIL+1))
  fi
}

echo "Verifying migration in: $APP_DIR"
echo

check "app.py / migration"      app.py                 "\"health\": \"TEXT DEFAULT 'auto'\""
check "app.py / dict exposure"  app.py                 "(row\[\"health\"\] if \"health\" in row.keys()"
check "app.py / API validation" app.py                 "health must be auto, green, amber, or red"
check "shared.js / constants"   static/shared.js       "STAGE_ORDER"
check "shared.js / helpers"     static/shared.js       "computeAutoHealth"
check "shared.js / progress fn" static/shared.js       "export function renderProgress"
check "shared.js / tab"         static/shared.js       "label: \"Progress\""
check "shared.js / lightbox"    static/shared.js       "Health (RAG)"
check "board.js / dispatch"     static/board.js       'viewMode === "progress"'
check "dashboard.js / dispatch" static/dashboard.js   'viewMode === "progress"'
check "styles.css / progress"   static/styles.css      ".progress-row {"
check "styles.css / health dot" static/styles.css      ".health-dot"

echo
echo "Verification: $PASS passed, $FAIL failed."
if [ "$FAIL" -gt 0 ]; then
  echo
  echo "Some checks failed — your file copy may be incomplete."
  echo "Re-copy the failing files from T:\\, or run rollback.sh to restore."
  exit 1
fi

echo
echo "All checks passed. Restart Flask if you haven't already, then load"
echo "the dashboard. You should see a fourth tab labeled 'Progress'."
