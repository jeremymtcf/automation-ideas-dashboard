# Migrating the Progress-tab changes to megaman

This bundle contains everything you need to safely deploy the new "Progress" tab to the live dashboard on megaman.

## What's changing

Five files are being replaced, and one schema column is being added:

| File | What changed |
|---|---|
| `app.py` | Adds `health` column to `ideas` table on startup. New API field on `idea_to_dict`, validation in `update_idea`. |
| `static/shared.js` | New constants (`STAGE_ORDER`, `STATUS_TO_STAGE`), helpers (`computeAutoHealth`, `effectiveHealth`), `renderProgress` function, "Progress" tab entry, "Health (RAG)" lightbox field. |
| `static/board.js` | Imports `renderProgress`, dispatches when `viewMode === "progress"`. |
| `static/dashboard.js` | Same as board.js — imports + dispatches. |
| `static/styles.css` | New CSS for `.progress-row`, `.stage-bar`, `.health-dot`, etc. |

The DB migration (`ALTER TABLE ideas ADD COLUMN health TEXT DEFAULT 'auto'`) is non-destructive — every existing idea gets `'auto'` as its starting value, which means health auto-computes from dates. No data is touched, no rows are rewritten.

The frontend changes are additive: a new tab, a new field in the lightbox edit form. Nothing in the existing Board / Timeline / Workflow views was modified.

## Prerequisites

- **SSH access to megaman** (same account that owns `/home/marcie/automation-ideas-dashboard`).
- **Y:\\ drive mounted via sshfs** to that same location on megaman.
- **A few minutes** when nobody else is actively using the admin dashboard, since you'll restart Flask mid-deploy.

If you're not sure how Flask runs on megaman, run `find-flask.sh` first (see step 4 below) — that's just diagnostic, it doesn't change anything.

## The procedure

Total time: 5–10 minutes. **The order matters** — `backup.sh` has to run *before* the new files overwrite the old ones, so step 0 and step 1 happen before step 2.

### 0. Copy the deploy bundle to megaman (the bundle ONLY, not the modified files yet)

In Windows Explorer, copy this folder — and only this folder — from T:\\ to Y:\\:

- `T:\…\automation-ideas-dashboard\_deploy-progress-tab\`  →  `Y:\automation-ideas-dashboard\_deploy-progress-tab\`

This puts `backup.sh`, `verify.sh`, `rollback.sh`, and `find-flask.sh` onto megaman so you can run them over SSH. **Do not copy the modified `app.py` or `static\` files yet** — that's step 2, and it has to happen *after* backup.

### 1. SSH to megaman and back up

```bash
ssh marcie@megaman
cd /home/marcie/automation-ideas-dashboard
bash _deploy-progress-tab/backup.sh
```

This creates `_backups/<timestamp>/` containing copies of `ideas.db` and the five source files. The latest backup path is recorded in `_backups/.latest` so `rollback.sh` can find it.

If your SSH user or app path is different, pass the path explicitly:

```bash
bash _deploy-progress-tab/backup.sh /path/to/automation-ideas-dashboard
```

### 2. Copy the modified files from T:\\ to Y:\\

Easiest: open Windows Explorer and copy these five files, overwriting the originals on Y:\\:

- `T:\…\automation-ideas-dashboard\app.py` → `Y:\automation-ideas-dashboard\app.py`
- `T:\…\automation-ideas-dashboard\static\shared.js` → `Y:\automation-ideas-dashboard\static\shared.js`
- `T:\…\automation-ideas-dashboard\static\board.js` → `Y:\automation-ideas-dashboard\static\board.js`
- `T:\…\automation-ideas-dashboard\static\dashboard.js` → `Y:\automation-ideas-dashboard\static\dashboard.js`
- `T:\…\automation-ideas-dashboard\static\styles.css` → `Y:\automation-ideas-dashboard\static\styles.css`

(Because Y:\\ is sshfs of megaman, these writes go straight to disk on megaman.)

You can also copy the whole `_deploy-progress-tab\` folder over so the scripts are reachable from the megaman side. That's already what step 1 assumes.

### 3. Verify the file copy actually completed

Back on megaman:

```bash
bash _deploy-progress-tab/verify.sh
```

This greps for distinctive strings introduced by the migration. A passing run looks like ~12 "ok" lines and zero failures. If anything fails, your file copy was incomplete — re-copy and re-run.

### 4. Find out how Flask is running (if you don't know)

```bash
bash _deploy-progress-tab/find-flask.sh
```

This won't change anything. It checks systemd units, running python processes, screen/tmux sessions, and which port is being listened on (5055 or 5066). The output tells you what command to run for restart.

### 5. Restart Flask

Pick the one that matches what `find-flask.sh` showed:

- **systemd service**: `sudo systemctl restart <unit-name>`
- **screen session**: `screen -r <name>` → Ctrl+C → `python app.py` → Ctrl+A then D to detach
- **tmux session**: `tmux attach -t <name>` → Ctrl+C → `python app.py` → Ctrl+B then D to detach
- **bare python process**: `kill <pid>` (or `pkill -f "python.*app.py"`), then start it again the way it was originally launched

The first time the new `app.py` imports, `init_db()` runs the `ALTER TABLE` to add the `health` column. This is fast (a few ms) and safe.

### 6. Verify in the browser

Hard-refresh the dashboard (Ctrl+F5 or Cmd+Shift+R) to bypass cached JS/CSS, then check three things:

1. The view tabs at the top show **Board · Timeline · Workflow · Progress**. The new "Progress" tab appears at the right.
2. Click into Board view — cards should look exactly like they did before. (No leaked progress bars, no extra rows. If you see anything that looks new on a card, that's a bug — let me know.)
3. Click the new Progress tab — you should see ideas grouped into "Needs attention", "On track", and "Closed" sections. With fresh data and no overrides, most ideas will land in "On track" since the auto-RAG only flags red/amber when targets are past or updates are stale.
4. As an admin, click any idea to open the lightbox edit form — there should be a new "Health (RAG)" select between Status and Priority, defaulting to "Auto".

## If something looks wrong

```bash
ssh marcie@megaman
cd /home/marcie/automation-ideas-dashboard
bash _deploy-progress-tab/rollback.sh
```

This restores the most recent backup of all five source files. It will *ask* before restoring `ideas.db` — say no unless you have a specific reason to wipe data added since the deploy. After rollback, restart Flask the same way you did in step 5.

If you need to roll back to a *specific* earlier backup (not the most recent), pass it explicitly:

```bash
bash _deploy-progress-tab/rollback.sh /home/marcie/automation-ideas-dashboard /home/marcie/automation-ideas-dashboard/_backups/20260504-153000
```

## Cleanup (later, when you're confident)

Backups in `_backups/` add up over time. Once you're confident the new code is stable (a week or two of no issues), feel free to:

```bash
# keep the most recent 3 backups, delete the rest
cd /home/marcie/automation-ideas-dashboard/_backups
ls -1t | grep -v '^\.' | tail -n +4 | xargs -r rm -rf
```

You can also delete the `_deploy-progress-tab/` folder itself once the deploy is done — it's just the migration kit, not part of the running app.
