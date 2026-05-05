#!/usr/bin/env bash
# find-flask.sh — figures out how Flask is currently running on megaman.
#
# Run this if you don't know whether Flask is under systemd, screen,
# tmux, or just a bare process. Prints what it finds so you know how to
# restart it.
#
# Usage:
#   bash find-flask.sh

echo "=== systemd services mentioning automation/flask/tcf/dashboard ==="
( systemctl list-units --type=service --all 2>/dev/null \
    | grep -iE 'automation|flask|tcf|dashboard' \
    || echo "  (none found at system level)" )
( systemctl --user list-units --type=service --all 2>/dev/null \
    | grep -iE 'automation|flask|tcf|dashboard' \
    || echo "  (none found at user level)" )
echo

echo "=== running python processes for app.py ==="
PROCS=$(ps -eo pid,user,etime,cmd 2>/dev/null | grep -E 'python.*app\.py' | grep -v grep || true)
if [ -n "$PROCS" ]; then
  echo "$PROCS"
else
  echo "  (no python app.py processes running)"
fi
echo

echo "=== screen sessions ==="
if command -v screen >/dev/null; then
  screen -ls 2>/dev/null | sed 's/^/  /' || echo "  (none)"
else
  echo "  (screen not installed)"
fi
echo

echo "=== tmux sessions ==="
if command -v tmux >/dev/null; then
  tmux list-sessions 2>/dev/null | sed 's/^/  /' || echo "  (no tmux sessions)"
else
  echo "  (tmux not installed)"
fi
echo

echo "=== port 5066 / 5055 listeners (default Flask ports for this app) ==="
if command -v ss >/dev/null; then
  ss -tlnp 2>/dev/null | grep -E ':(5055|5066)\b' | sed 's/^/  /' \
    || echo "  (nothing listening on 5055/5066)"
else
  netstat -tlnp 2>/dev/null | grep -E ':(5055|5066)\b' | sed 's/^/  /' \
    || echo "  (nothing listening on 5055/5066)"
fi
echo

echo "Interpretation:"
echo "  - If a systemd service is listed: restart it with 'sudo systemctl restart <name>'"
echo "  - If a python app.py process is listed AND a screen/tmux session exists:"
echo "      reattach the session (screen -r <name> / tmux attach -t <name>),"
echo "      Ctrl+C the running process, then re-run 'python app.py'"
echo "  - If only the bare python process is listed:"
echo "      kill <pid> (the PID printed above), then start it again — but be"
echo "      aware it may have been launched in a way that auto-restarts."
