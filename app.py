import json
import os
import re
import sqlite3
import uuid
from datetime import datetime
from functools import wraps
from pathlib import Path

from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    send_from_directory,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "ideas.db"
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".webp"}
STATUS_ORDER = [
    "submitted", "ideation", "planned", "in_progress",
    "in_testing", "completed", "abandoned",
]
USER_ROLES = {"admin", "viewer"}
HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

DEFAULT_TITLE = "Untitled idea"
DEFAULT_CATEGORY = "Uncategorized"
DEFAULT_EFFORT = "Unknown"
DEFAULT_PRIORITY = "Medium"

DEFAULT_CARD_STYLE_CONFIG = {
    "groupBy": "priority",
    "priorityColors": {
        "critical": "#2a1111",
        "high": "#251908",
        "medium": "#0e1e14",
        "low": "#0e1524",
    },
    "statusColors": {
        "submitted": "#141720",
        "ideation": "#1a1228",
        "planned": "#1c1c0a",
        "in_progress": "#241508",
        "in_testing": "#0e1e1e",
        "completed": "#0c1e14",
        "abandoned": "#1e1010",
    },
}

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024
app.config["SECRET_KEY"] = os.getenv("TCF_DASHBOARD_SECRET_KEY", "dev-change-me")

app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_prefix=1)

ADMIN_EMAIL = os.getenv("TCF_ADMIN_EMAIL", "admin@tcf.local").strip().lower()
ADMIN_PASSWORD = os.getenv("TCF_ADMIN_PASSWORD", "change-this-admin-password")

# ── Microsoft Entra ID (Azure AD) SSO ──────────────────────
SSO_ENABLED = os.getenv("TCF_SSO_ENABLED", "").lower() in ("1", "true", "yes")
SSO_CLIENT_ID = os.getenv("TCF_SSO_CLIENT_ID", "")
SSO_CLIENT_SECRET = os.getenv("TCF_SSO_CLIENT_SECRET", "")
SSO_TENANT_ID = os.getenv("TCF_SSO_TENANT_ID", "")
SSO_AUTHORITY = f"https://login.microsoftonline.com/{SSO_TENANT_ID}" if SSO_TENANT_ID else ""
SSO_SCOPES = ["User.Read"]

# Comma-separated list of emails that get admin role on SSO login
SSO_ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.getenv("TCF_SSO_ADMINS", "").split(",")
    if e.strip()
}

_msal_app = None

def get_msal_app():
    global _msal_app
    if _msal_app is None and SSO_ENABLED:
        import msal
        _msal_app = msal.ConfidentialClientApplication(
            SSO_CLIENT_ID,
            authority=SSO_AUTHORITY,
            client_credential=SSO_CLIENT_SECRET,
        )
    return _msal_app


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def now_iso():
    return datetime.utcnow().isoformat(timespec="seconds") + "Z"


def sanitize_required_defaults(payload):
    title = payload.get("title", "").strip() or DEFAULT_TITLE
    category = payload.get("category", "").strip() or DEFAULT_CATEGORY
    status = payload.get("status", "").strip() or "submitted"
    effort = payload.get("effort", "").strip() or DEFAULT_EFFORT
    priority = payload.get("priority", "").strip() or DEFAULT_PRIORITY
    summary = payload.get("summary", "").strip()

    if status not in STATUS_ORDER:
        status = "submitted"

    return {
        "title": title,
        "category": category,
        "status": status,
        "effort": effort,
        "priority": priority,
        "summary": summary,
    }


def current_role():
    return (session.get("user_role") or "").strip().lower()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if session.get("user_id"):
            return view(*args, **kwargs)

        if request.path.startswith("/api/"):
            return jsonify({"error": "Unauthorized"}), 401
        return redirect(url_for("login", next=request.path))

    return wrapped


def admin_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if session.get("user_id") and current_role() == "admin":
            return view(*args, **kwargs)

        if request.path.startswith("/api/"):
            return jsonify({"error": "Forbidden"}), 403

        if not session.get("user_id"):
            return redirect(url_for("login", next=request.path))

        return redirect(url_for("view_board"))

    return wrapped


def ensure_user_columns(conn):
    cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(users)").fetchall()
    }
    if "is_active" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1")
    if "updated_at" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''")
        conn.execute("UPDATE users SET updated_at = created_at WHERE updated_at = ''")


def ensure_idea_columns(conn):
    cols = {
        row["name"]
        for row in conn.execute("PRAGMA table_info(ideas)").fetchall()
    }
    new_cols = {
        "assignee_email": "TEXT",
        "start_date": "TEXT",
        "target_date": "TEXT",
        "tags": "TEXT DEFAULT '[]'",
        "is_actual": "INTEGER DEFAULT 0",
        "process_phases": "TEXT DEFAULT '[]'",
        "process_notes": "TEXT",
        "health": "TEXT DEFAULT 'auto'",
        "hours_saved": "REAL",
        "money_saved": "REAL",
        "is_pinned": "INTEGER DEFAULT 0",
        "estimated_hours": "REAL",
    }
    for col_name, col_type in new_cols.items():
        if col_name not in cols:
            conn.execute(f"ALTER TABLE ideas ADD COLUMN {col_name} {col_type}")


def init_db():
    with get_conn() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS ideas (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                submitter_name TEXT,
                submitter_email TEXT,
                department TEXT,
                category TEXT NOT NULL,
                status TEXT NOT NULL,
                effort TEXT NOT NULL,
                priority TEXT NOT NULL,
                summary TEXT NOT NULL,
                details TEXT,
                impact TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idea_images (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id INTEGER NOT NULL,
                file_name TEXT NOT NULL,
                original_name TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        ensure_user_columns(conn)
        ensure_idea_columns(conn)

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idea_milestones (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id INTEGER NOT NULL,
                status TEXT NOT NULL,
                reached_at TEXT NOT NULL,
                set_by_email TEXT,
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS saved_filters (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                filter_config TEXT NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS subtasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                start_date TEXT,
                target_date TEXT,
                is_actual INTEGER DEFAULT 0,
                sort_order INTEGER DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idea_notes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id INTEGER NOT NULL,
                content TEXT NOT NULL,
                author_email TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        # Ensure pinned_date column on idea_notes
        note_cols = {row["name"] for row in conn.execute("PRAGMA table_info(idea_notes)").fetchall()}
        if "pinned_date" not in note_cols:
            conn.execute("ALTER TABLE idea_notes ADD COLUMN pinned_date TEXT")

        # Migrate legacy statuses
        conn.execute("UPDATE ideas SET status = 'ideation' WHERE status = 'triage'")
        conn.execute("UPDATE ideas SET status = 'ideation' WHERE status = 'in_discovery'")
        conn.execute("UPDATE ideas SET status = 'in_progress' WHERE status = 'started'")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_user_id INTEGER,
                actor_email TEXT,
                action TEXT NOT NULL,
                target_type TEXT,
                target_id TEXT,
                details TEXT,
                created_at TEXT NOT NULL
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                setting_key TEXT PRIMARY KEY,
                setting_value TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS subtask_dependencies (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                from_subtask_id INTEGER NOT NULL,
                to_subtask_id INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                FOREIGN KEY (from_subtask_id) REFERENCES subtasks(id) ON DELETE CASCADE,
                FOREIGN KEY (to_subtask_id) REFERENCES subtasks(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS whiteboard_state (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id     INTEGER NOT NULL UNIQUE,
                tile_data   TEXT NOT NULL DEFAULT '[]',
                connections TEXT NOT NULL DEFAULT '[]',
                excalidraw  TEXT NOT NULL DEFAULT '{}',
                updated_at  TEXT NOT NULL DEFAULT '',
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
            )
            """
        )

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS idea_votes (
                id         INTEGER PRIMARY KEY AUTOINCREMENT,
                idea_id    INTEGER NOT NULL,
                user_id    INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(idea_id, user_id),
                FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_votes_idea ON idea_votes(idea_id)"
        )

        existing_admin = conn.execute(
            "SELECT id FROM users WHERE email = ?",
            (ADMIN_EMAIL,),
        ).fetchone()

        if not existing_admin:
            now = now_iso()
            conn.execute(
                """
                INSERT INTO users (email, password_hash, role, created_at, updated_at, is_active)
                VALUES (?, ?, 'admin', ?, ?, 1)
                """,
                (ADMIN_EMAIL, generate_password_hash(ADMIN_PASSWORD), now, now),
            )

        existing_style = conn.execute(
            "SELECT setting_key FROM settings WHERE setting_key = 'card_style_config'"
        ).fetchone()
        if not existing_style:
            conn.execute(
                """
                INSERT INTO settings (setting_key, setting_value, updated_at)
                VALUES ('card_style_config', ?, ?)
                """,
                (json.dumps(DEFAULT_CARD_STYLE_CONFIG), now_iso()),
            )

        if not conn.execute(
            "SELECT setting_key FROM settings WHERE setting_key = 'hourly_rate'"
        ).fetchone():
            conn.execute(
                "INSERT INTO settings (setting_key, setting_value, updated_at) VALUES ('hourly_rate', '150', ?)",
                (now_iso(),),
            )

        existing_style_row = conn.execute(
            "SELECT setting_value FROM settings WHERE setting_key = 'card_style_config'"
        ).fetchone()
        if existing_style_row:
            try:
                existing_config = json.loads(existing_style_row["setting_value"])
                status_colors = existing_config.get("statusColors", {})
                updated = False
                for key, value in DEFAULT_CARD_STYLE_CONFIG["statusColors"].items():
                    if key not in status_colors:
                        status_colors[key] = value
                        updated = True
                if updated:
                    existing_config["statusColors"] = status_colors
                    conn.execute(
                        "UPDATE settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'card_style_config'",
                        (json.dumps(existing_config), now_iso()),
                    )
            except (TypeError, json.JSONDecodeError):
                pass


def allowed_file(filename):
    ext = Path(filename).suffix.lower()
    return ext in ALLOWED_IMAGE_EXTENSIONS


def user_to_dict(row):
    return {
        "id": row["id"],
        "email": row["email"],
        "role": row["role"],
        "isActive": bool(row["is_active"]),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def idea_to_dict(row, images, vote_count=0, user_has_voted=False):
    try:
        tags = json.loads(row["tags"] or "[]")
    except (TypeError, json.JSONDecodeError):
        tags = []

    try:
        process_phases = json.loads(row["process_phases"] or "[]")
    except (TypeError, json.JSONDecodeError):
        process_phases = []

    row_keys = row.keys()
    return {
        "id": row["id"],
        "title": row["title"],
        "submitterName": row["submitter_name"],
        "submitterEmail": row["submitter_email"],
        "department": row["department"],
        "category": row["category"],
        "status": row["status"],
        "effort": row["effort"],
        "priority": row["priority"],
        "summary": row["summary"],
        "details": row["details"],
        "impact": row["impact"],
        "assigneeEmail": row["assignee_email"],
        "startDate": row["start_date"],
        "targetDate": row["target_date"],
        "isActual": bool(row["is_actual"]),
        "tags": tags,
        "processPhases": process_phases,
        "processNotes": row["process_notes"],
        "health": (row["health"] if "health" in row_keys else "auto"),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "images": [f"/uploads/{img['file_name']}" for img in images],
        "hoursSaved": row["hours_saved"] if "hours_saved" in row_keys else None,
        "moneySaved": row["money_saved"] if "money_saved" in row_keys else None,
        "isPinned": bool(row["is_pinned"]) if "is_pinned" in row_keys and row["is_pinned"] is not None else False,
        "estimatedHours": row["estimated_hours"] if "estimated_hours" in row_keys else None,
        "voteCount": vote_count,
        "userHasVoted": user_has_voted,
    }


def fetch_all_ideas(conn, user_id=None):
    rows = conn.execute(
        """
        SELECT *
        FROM ideas
        ORDER BY
            CASE status
                WHEN 'submitted' THEN 1
                WHEN 'triage' THEN 2
                WHEN 'in_discovery' THEN 3
                WHEN 'planned' THEN 4
                WHEN 'in_progress' THEN 5
                WHEN 'completed' THEN 6
                ELSE 99
            END,
            created_at DESC
        """
    ).fetchall()

    idea_ids = [row["id"] for row in rows]
    image_map = {idea_id: [] for idea_id in idea_ids}

    if idea_ids:
        placeholders = ",".join("?" for _ in idea_ids)
        image_rows = conn.execute(
            f"SELECT idea_id, file_name FROM idea_images WHERE idea_id IN ({placeholders})",
            idea_ids,
        ).fetchall()
        for image_row in image_rows:
            image_map[image_row["idea_id"]].append(image_row)

    # Bulk-load vote counts and current user's votes
    vote_counts = {}
    user_voted_ids = set()
    if idea_ids:
        placeholders = ",".join("?" for _ in idea_ids)
        for vrow in conn.execute(
            f"SELECT idea_id, COUNT(*) as cnt FROM idea_votes WHERE idea_id IN ({placeholders}) GROUP BY idea_id",
            idea_ids,
        ).fetchall():
            vote_counts[vrow["idea_id"]] = vrow["cnt"]
        if user_id:
            for vrow in conn.execute(
                f"SELECT idea_id FROM idea_votes WHERE user_id = ? AND idea_id IN ({placeholders})",
                [user_id] + idea_ids,
            ).fetchall():
                user_voted_ids.add(vrow["idea_id"])

    return [
        idea_to_dict(
            row,
            image_map.get(row["id"], []),
            vote_count=vote_counts.get(row["id"], 0),
            user_has_voted=(row["id"] in user_voted_ids),
        )
        for row in rows
    ]


def get_card_style_config(conn):
    row = conn.execute(
        "SELECT setting_value FROM settings WHERE setting_key = 'card_style_config'"
    ).fetchone()
    if not row:
        return DEFAULT_CARD_STYLE_CONFIG
    try:
        parsed = json.loads(row["setting_value"])
    except (TypeError, json.JSONDecodeError):
        return DEFAULT_CARD_STYLE_CONFIG

    cfg = dict(DEFAULT_CARD_STYLE_CONFIG)
    cfg.update({k: v for k, v in parsed.items() if k in cfg})

    for section in ("priorityColors", "statusColors"):
        merged = dict(DEFAULT_CARD_STYLE_CONFIG[section])
        incoming = parsed.get(section) if isinstance(parsed.get(section), dict) else {}
        for key, value in incoming.items():
            if isinstance(value, str) and HEX_COLOR_RE.fullmatch(value):
                merged[key] = value
        cfg[section] = merged

    if cfg.get("groupBy") not in {"priority", "status"}:
        cfg["groupBy"] = "priority"

    return cfg


def validate_card_style_config(payload):
    if not isinstance(payload, dict):
        return None, "Invalid payload"

    group_by = payload.get("groupBy")
    if group_by not in {"priority", "status"}:
        return None, "groupBy must be priority or status"

    out = {
        "groupBy": group_by,
        "priorityColors": dict(DEFAULT_CARD_STYLE_CONFIG["priorityColors"]),
        "statusColors": dict(DEFAULT_CARD_STYLE_CONFIG["statusColors"]),
    }

    for section, allowed_keys in (
        ("priorityColors", DEFAULT_CARD_STYLE_CONFIG["priorityColors"].keys()),
        ("statusColors", DEFAULT_CARD_STYLE_CONFIG["statusColors"].keys()),
    ):
        incoming = payload.get(section)
        if not isinstance(incoming, dict):
            return None, f"{section} must be an object"
        for key in allowed_keys:
            value = incoming.get(key)
            if not isinstance(value, str) or not HEX_COLOR_RE.fullmatch(value):
                return None, f"{section}.{key} must be a hex color like #AABBCC"
            out[section][key] = value

    return out, None


def log_audit(conn, action, target_type=None, target_id=None, details=None):
    conn.execute(
        """
        INSERT INTO audit_logs (actor_user_id, actor_email, action, target_type, target_id, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            session.get("user_id"),
            session.get("user_email"),
            action,
            target_type,
            str(target_id) if target_id is not None else None,
            json.dumps(details or {}),
            now_iso(),
        ),
    )


@app.get("/")
def intake_page():
    return render_template("intake.html")


@app.route("/login", methods=["GET", "POST"])
def login():
    if request.method == "GET":
        return render_template("login.html", sso_enabled=SSO_ENABLED)

    email = request.form.get("email", "").strip().lower()
    password = request.form.get("password", "")

    with get_conn() as conn:
        user = conn.execute(
            "SELECT id, email, password_hash, role, is_active FROM users WHERE email = ?",
            (email,),
        ).fetchone()

    if not user or not check_password_hash(user["password_hash"], password):
        return render_template("login.html", error="Invalid credentials."), 401
    if not user["is_active"]:
        return render_template("login.html", error="Account inactive. Contact an admin."), 403

    session["user_id"] = user["id"]
    session["user_email"] = user["email"]
    session["user_role"] = user["role"]

    next_url = request.args.get("next")
    if next_url:
        return redirect(next_url)

    if user["role"] == "admin":
        return redirect(url_for("dashboard"))
    return redirect(url_for("view_board"))


@app.get("/auth/sso")
def sso_login():
    if not SSO_ENABLED:
        return redirect(url_for("login"))
    msal_app = get_msal_app()
    redirect_uri = url_for("sso_callback", _external=True)
    auth_url = msal_app.get_authorization_request_url(
        SSO_SCOPES,
        redirect_uri=redirect_uri,
        state=request.args.get("next", ""),
    )
    return redirect(auth_url)


@app.get("/auth/callback")
def sso_callback():
    if not SSO_ENABLED:
        return redirect(url_for("login"))

    code = request.args.get("code")
    if not code:
        return render_template("login.html", error="SSO authentication failed."), 400

    msal_app = get_msal_app()
    redirect_uri = url_for("sso_callback", _external=True)
    result = msal_app.acquire_token_by_authorization_code(
        code, scopes=SSO_SCOPES, redirect_uri=redirect_uri,
    )

    if "error" in result:
        return render_template(
            "login.html",
            error=f"SSO error: {result.get('error_description', result['error'])}",
        ), 401

    # Extract user info from the ID token claims
    claims = result.get("id_token_claims", {})
    email = (claims.get("preferred_username") or claims.get("email", "")).strip().lower()
    display_name = claims.get("name", email)

    if not email:
        return render_template("login.html", error="Could not determine email from SSO."), 400

    # Determine role: admin if in the allowlist
    role = "admin" if email in SSO_ADMIN_EMAILS else "viewer"

    # Find or create the user
    now = now_iso()
    with get_conn() as conn:
        user = conn.execute(
            "SELECT id, email, role, is_active FROM users WHERE email = ?",
            (email,),
        ).fetchone()

        if user:
            if not user["is_active"]:
                return render_template("login.html", error="Account inactive. Contact an admin."), 403
            # Update role if admin list changed
            if email in SSO_ADMIN_EMAILS and user["role"] != "admin":
                conn.execute(
                    "UPDATE users SET role = 'admin', updated_at = ? WHERE id = ?",
                    (now, user["id"]),
                )
            user_id = user["id"]
            user_role = "admin" if email in SSO_ADMIN_EMAILS else user["role"]
        else:
            # Auto-create user on first SSO login
            cursor = conn.execute(
                """
                INSERT INTO users (email, password_hash, role, is_active, created_at, updated_at)
                VALUES (?, ?, ?, 1, ?, ?)
                """,
                (email, generate_password_hash(uuid.uuid4().hex), role, now, now),
            )
            user_id = cursor.lastrowid
            user_role = role
            log_audit(
                conn,
                action="user_created_via_sso",
                target_type="user",
                target_id=user_id,
                details={"email": email, "role": role, "name": display_name},
            )

    session["user_id"] = user_id
    session["user_email"] = email
    session["user_role"] = user_role

    next_url = request.args.get("state", "").strip()
    if next_url:
        return redirect(next_url)
    if user_role == "admin":
        return redirect(url_for("dashboard"))
    return redirect(url_for("view_board"))


@app.get("/logout")
def logout():
    session.clear()
    if SSO_ENABLED:
        return redirect(url_for("login"))
    return redirect(url_for("login"))


@app.get("/dashboard")
@admin_required
def dashboard():
    return render_template(
        "dashboard.html",
        status_order=STATUS_ORDER,
        user_email=session.get("user_email"),
    )


@app.get("/board")
def view_board():
    return render_template("board.html", status_order=STATUS_ORDER)


@app.get("/uploads/<path:filename>")
def upload_file(filename):
    return send_from_directory(UPLOAD_DIR, filename)


@app.get("/api/ideas")
@login_required
def list_ideas():
    with get_conn() as conn:
        ideas = fetch_all_ideas(conn, user_id=session.get("user_id"))
    return jsonify({"ideas": ideas})


@app.get("/api/public-ideas")
def list_public_ideas():
    with get_conn() as conn:
        ideas = fetch_all_ideas(conn)
    return jsonify({"ideas": ideas})


@app.post("/api/ideas")
def create_idea():
    form = request.form
    submitter_name = form.get("submitter_name", "").strip()
    if not submitter_name:
        return jsonify({"error": "submitter_name is required"}), 400

    defaults = sanitize_required_defaults(form)
    ts = now_iso()

    with get_conn() as conn:
        cursor = conn.execute(
            """
            INSERT INTO ideas (
                title, submitter_name, submitter_email, department,
                category, status, effort, priority,
                summary, details, impact, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                defaults["title"],
                submitter_name,
                form.get("submitter_email", "").strip(),
                form.get("department", "").strip(),
                defaults["category"],
                "submitted",
                defaults["effort"],
                defaults["priority"],
                defaults["summary"],
                form.get("details", "").strip(),
                form.get("impact", "").strip(),
                ts,
                ts,
            ),
        )
        idea_id = cursor.lastrowid

        files = request.files.getlist("images")
        for file in files:
            if not file or not file.filename or not allowed_file(file.filename):
                continue

            ext = Path(file.filename).suffix.lower()
            generated_name = f"{idea_id}_{uuid.uuid4().hex}{ext}"
            safe_name = secure_filename(generated_name)
            file.save(UPLOAD_DIR / safe_name)

            conn.execute(
                """
                INSERT INTO idea_images (idea_id, file_name, original_name, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (idea_id, safe_name, file.filename, ts),
            )

        idea_row = conn.execute("SELECT * FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        image_rows = conn.execute(
            "SELECT file_name FROM idea_images WHERE idea_id = ?",
            (idea_id,),
        ).fetchall()

    return jsonify({"idea": idea_to_dict(idea_row, image_rows)}), 201


@app.patch("/api/ideas/<int:idea_id>")
@admin_required
def update_idea(idea_id):
    payload = request.get_json(silent=True) or {}

    editable_map = {
        "title": "title",
        "submitterName": "submitter_name",
        "submitterEmail": "submitter_email",
        "department": "department",
        "category": "category",
        "status": "status",
        "effort": "effort",
        "priority": "priority",
        "summary": "summary",
        "details": "details",
        "impact": "impact",
        "assigneeEmail": "assignee_email",
        "startDate": "start_date",
        "targetDate": "target_date",
        "processNotes": "process_notes",
    }

    updates = {}
    for api_key, column in editable_map.items():
        if api_key in payload and isinstance(payload[api_key], str):
            updates[column] = payload[api_key].strip()

    # Handle isActual separately (boolean, not string)
    if "isActual" in payload and isinstance(payload["isActual"], bool):
        updates["is_actual"] = 1 if payload["isActual"] else 0

    # isPinned — boolean
    if "isPinned" in payload and isinstance(payload["isPinned"], bool):
        updates["is_pinned"] = 1 if payload["isPinned"] else 0

    # Numeric metric fields
    for api_key, col in [("hoursSaved", "hours_saved"), ("moneySaved", "money_saved"), ("estimatedHours", "estimated_hours")]:
        if api_key in payload:
            val = payload[api_key]
            if val is None or isinstance(val, (int, float)):
                updates[col] = val

    # Handle tags separately (array, not string)
    if "tags" in payload and isinstance(payload["tags"], list):
        cleaned_tags = [
            t.strip().lower() for t in payload["tags"]
            if isinstance(t, str) and t.strip()
        ]
        updates["tags"] = json.dumps(sorted(set(cleaned_tags)))

    # Handle processPhases separately (array of phase keys)
    if "processPhases" in payload and isinstance(payload["processPhases"], list):
        valid_phases = {
            "pre_design", "schematic_design", "design_development",
            "construction_docs", "construction_admin", "post_construction",
        }
        cleaned_phases = [
            p for p in payload["processPhases"]
            if isinstance(p, str) and p in valid_phases
        ]
        # Preserve insertion order; dedupe
        seen = set()
        deduped = [p for p in cleaned_phases if not (p in seen or seen.add(p))]
        updates["process_phases"] = json.dumps(deduped)

    if "health" in payload and isinstance(payload["health"], str):
        h = payload["health"].strip().lower()
        if h not in {"auto", "green", "amber", "red"}:
            return jsonify({"error": "health must be auto, green, amber, or red"}), 400
        updates["health"] = h

    if not updates:
        return jsonify({"error": "No valid update fields provided"}), 400

    if "submitter_name" in updates and not updates["submitter_name"]:
        return jsonify({"error": "submitterName is required"}), 400

    if "title" in updates and not updates["title"]:
        updates["title"] = DEFAULT_TITLE
    if "category" in updates and not updates["category"]:
        updates["category"] = DEFAULT_CATEGORY
    if "effort" in updates and not updates["effort"]:
        updates["effort"] = DEFAULT_EFFORT
    if "priority" in updates and not updates["priority"]:
        updates["priority"] = DEFAULT_PRIORITY

    if "status" in updates and updates["status"] not in STATUS_ORDER:
        return jsonify({"error": "invalid status"}), 400

    # Detect status change for milestone logging
    new_status = updates.get("status")
    old_status = None
    if new_status:
        with get_conn() as conn:
            old_row = conn.execute(
                "SELECT status FROM ideas WHERE id = ?", (idea_id,)
            ).fetchone()
            if old_row:
                old_status = old_row["status"]

    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{column} = ?" for column in updates.keys())
    values = list(updates.values()) + [idea_id]

    with get_conn() as conn:
        cursor = conn.execute(f"UPDATE ideas SET {set_clause} WHERE id = ?", values)
        if cursor.rowcount == 0:
            return jsonify({"error": "Idea not found"}), 404

        # Log milestone if status changed
        if new_status and old_status and new_status != old_status:
            conn.execute(
                """
                INSERT INTO idea_milestones (idea_id, status, reached_at, set_by_email)
                VALUES (?, ?, ?, ?)
                """,
                (idea_id, new_status, now_iso(), session.get("user_email")),
            )

        idea_row = conn.execute("SELECT * FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        image_rows = conn.execute(
            "SELECT file_name FROM idea_images WHERE idea_id = ?",
            (idea_id,),
        ).fetchall()
        log_audit(
            conn,
            action="idea_updated",
            target_type="idea",
            target_id=idea_id,
            details={"fields": sorted(list(updates.keys()))},
        )

    return jsonify({"idea": idea_to_dict(idea_row, image_rows)})


@app.post("/api/ideas/<int:idea_id>/vote")
@login_required
def toggle_vote(idea_id):
    user_id = session["user_id"]
    with get_conn() as conn:
        existing = conn.execute(
            "SELECT id FROM idea_votes WHERE idea_id = ? AND user_id = ?",
            (idea_id, user_id),
        ).fetchone()
        if existing:
            conn.execute(
                "DELETE FROM idea_votes WHERE idea_id = ? AND user_id = ?",
                (idea_id, user_id),
            )
            user_has_voted = False
        else:
            if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
                return jsonify({"error": "Idea not found"}), 404
            conn.execute(
                "INSERT INTO idea_votes (idea_id, user_id, created_at) VALUES (?, ?, ?)",
                (idea_id, user_id, now_iso()),
            )
            user_has_voted = True
        count = conn.execute(
            "SELECT COUNT(*) FROM idea_votes WHERE idea_id = ?", (idea_id,)
        ).fetchone()[0]
    return jsonify({"voteCount": count, "userHasVoted": user_has_voted})


@app.get("/api/settings/hourly-rate")
@login_required
def get_hourly_rate():
    with get_conn() as conn:
        row = conn.execute(
            "SELECT setting_value FROM settings WHERE setting_key = 'hourly_rate'"
        ).fetchone()
    rate = float(row["setting_value"]) if row else 150.0
    return jsonify({"hourlyRate": rate})


@app.patch("/api/settings/hourly-rate")
@admin_required
def update_hourly_rate():
    payload = request.get_json(silent=True) or {}
    rate = payload.get("hourlyRate")
    if rate is None or not isinstance(rate, (int, float)) or rate < 0:
        return jsonify({"error": "hourlyRate must be a non-negative number"}), 400
    with get_conn() as conn:
        conn.execute(
            """
            INSERT INTO settings (setting_key, setting_value, updated_at)
            VALUES ('hourly_rate', ?, ?)
            ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at
            """,
            (str(float(rate)), now_iso()),
        )
        log_audit(conn, action="hourly_rate_updated", details={"hourlyRate": rate})
    return jsonify({"hourlyRate": float(rate)})


@app.delete("/api/ideas/<int:idea_id>")
@admin_required
def delete_idea(idea_id):
    with get_conn() as conn:
        row = conn.execute("SELECT id, title FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        if not row:
            return jsonify({"error": "Idea not found"}), 404

        # Images are CASCADE deleted via FK, but clean up files too
        image_rows = conn.execute(
            "SELECT file_name FROM idea_images WHERE idea_id = ?", (idea_id,)
        ).fetchall()
        for img in image_rows:
            img_path = UPLOAD_DIR / img["file_name"]
            if img_path.exists():
                img_path.unlink()

        conn.execute("DELETE FROM ideas WHERE id = ?", (idea_id,))
        log_audit(
            conn,
            action="idea_deleted",
            target_type="idea",
            target_id=idea_id,
            details={"title": row["title"]},
        )

    return jsonify({"ok": True})


@app.get("/api/users")
@admin_required
def list_users():
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, email, role, is_active, created_at, updated_at FROM users ORDER BY email"
        ).fetchall()
    return jsonify({"users": [user_to_dict(row) for row in rows]})


@app.post("/api/users")
@admin_required
def create_user():
    payload = request.get_json(silent=True) or {}
    email = str(payload.get("email", "")).strip().lower()
    password = str(payload.get("password", ""))
    role = str(payload.get("role", "viewer")).strip().lower()

    if not email or "@" not in email:
        return jsonify({"error": "Valid email is required"}), 400
    if len(password) < 8:
        return jsonify({"error": "Password must be at least 8 characters"}), 400
    if role not in USER_ROLES:
        return jsonify({"error": "Invalid role"}), 400

    now = now_iso()
    try:
        with get_conn() as conn:
            cursor = conn.execute(
                """
                INSERT INTO users (email, password_hash, role, is_active, created_at, updated_at)
                VALUES (?, ?, ?, 1, ?, ?)
                """,
                (email, generate_password_hash(password), role, now, now),
            )
            row = conn.execute(
                "SELECT id, email, role, is_active, created_at, updated_at FROM users WHERE id = ?",
                (cursor.lastrowid,),
            ).fetchone()
            log_audit(
                conn,
                action="user_created",
                target_type="user",
                target_id=row["id"],
                details={"email": email, "role": role},
            )
    except sqlite3.IntegrityError:
        return jsonify({"error": "User already exists"}), 409

    return jsonify({"user": user_to_dict(row)}), 201


@app.patch("/api/users/<int:user_id>/password")
@admin_required
def reset_user_password(user_id):
    payload = request.get_json(silent=True) or {}
    password = str(payload.get("password", ""))

    if len(password) < 8:
        return jsonify({"error": "Password must be at least 8 characters"}), 400

    with get_conn() as conn:
        cursor = conn.execute(
            "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?",
            (generate_password_hash(password), now_iso(), user_id),
        )
        if cursor.rowcount == 0:
            return jsonify({"error": "User not found"}), 404
        log_audit(
            conn,
            action="password_reset",
            target_type="user",
            target_id=user_id,
            details={},
        )

    return jsonify({"ok": True})


@app.patch("/api/users/<int:user_id>/role")
@admin_required
def update_user_role(user_id):
    payload = request.get_json(silent=True) or {}
    role = str(payload.get("role", "")).strip().lower()

    if role not in USER_ROLES:
        return jsonify({"error": "Invalid role"}), 400

    with get_conn() as conn:
        current = conn.execute(
            "SELECT id, role, is_active FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not current:
            return jsonify({"error": "User not found"}), 404

        if current["role"] == "admin" and role != "admin" and current["is_active"]:
            admins = conn.execute(
                "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND is_active = 1"
            ).fetchone()["total"]
            if admins <= 1:
                return jsonify({"error": "Cannot remove the last active admin"}), 400

        conn.execute(
            "UPDATE users SET role = ?, updated_at = ? WHERE id = ?",
            (role, now_iso(), user_id),
        )
        log_audit(
            conn,
            action="role_updated",
            target_type="user",
            target_id=user_id,
            details={"role": role},
        )

    return jsonify({"ok": True})


@app.patch("/api/users/<int:user_id>/active")
@admin_required
def update_user_active(user_id):
    payload = request.get_json(silent=True) or {}
    is_active = payload.get("isActive")

    if not isinstance(is_active, bool):
        return jsonify({"error": "isActive must be true or false"}), 400

    with get_conn() as conn:
        current = conn.execute(
            "SELECT id, email, role, is_active FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
        if not current:
            return jsonify({"error": "User not found"}), 404

        if current["id"] == session.get("user_id") and not is_active:
            return jsonify({"error": "You cannot deactivate your own account"}), 400

        if current["role"] == "admin" and current["is_active"] and not is_active:
            admins = conn.execute(
                "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND is_active = 1"
            ).fetchone()["total"]
            if admins <= 1:
                return jsonify({"error": "Cannot deactivate the last active admin"}), 400

        conn.execute(
            "UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?",
            (1 if is_active else 0, now_iso(), user_id),
        )
        log_audit(
            conn,
            action="user_activated" if is_active else "user_deactivated",
            target_type="user",
            target_id=user_id,
            details={"email": current["email"]},
        )

    return jsonify({"ok": True})


@app.get("/api/audit-logs")
@admin_required
def list_audit_logs():
    limit = request.args.get("limit", "100")
    try:
        n = max(1, min(500, int(limit)))
    except ValueError:
        n = 100

    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, actor_email, action, target_type, target_id, details, created_at
            FROM audit_logs
            ORDER BY id DESC
            LIMIT ?
            """,
            (n,),
        ).fetchall()

    logs = []
    for row in rows:
        try:
            details = json.loads(row["details"] or "{}")
        except (TypeError, json.JSONDecodeError):
            details = {}
        logs.append(
            {
                "id": row["id"],
                "actorEmail": row["actor_email"],
                "action": row["action"],
                "targetType": row["target_type"],
                "targetId": row["target_id"],
                "details": details,
                "createdAt": row["created_at"],
            }
        )

    return jsonify({"logs": logs})


@app.get("/api/card-style")
def get_card_style():
    with get_conn() as conn:
        config = get_card_style_config(conn)
    return jsonify({"config": config})


@app.patch("/api/card-style")
@admin_required
def update_card_style():
    payload = request.get_json(silent=True) or {}
    config, error = validate_card_style_config(payload)
    if error:
        return jsonify({"error": error}), 400

    with get_conn() as conn:
        conn.execute(
            "UPDATE settings SET setting_value = ?, updated_at = ? WHERE setting_key = 'card_style_config'",
            (json.dumps(config), now_iso()),
        )
        log_audit(
            conn,
            action="card_style_updated",
            target_type="settings",
            target_id="card_style_config",
            details={"groupBy": config["groupBy"]},
        )

    return jsonify({"config": config})


@app.get("/api/roadmap-feed")
@login_required
def roadmap_feed():
    with get_conn() as conn:
        ideas = fetch_all_ideas(conn)

    return jsonify(
        {
            "generatedAt": now_iso(),
            "source": "tcf-automation-intake",
            "items": ideas,
        }
    )


@app.get("/api/ideas/<int:idea_id>/milestones")
def get_idea_milestones(idea_id):
    with get_conn() as conn:
        rows = conn.execute(
            """
            SELECT id, status, reached_at, set_by_email
            FROM idea_milestones
            WHERE idea_id = ?
            ORDER BY reached_at ASC, id ASC
            """,
            (idea_id,),
        ).fetchall()

    milestones = [
        {
            "id": row["id"],
            "status": row["status"],
            "reachedAt": row["reached_at"],
            "setByEmail": row["set_by_email"],
        }
        for row in rows
    ]
    return jsonify({"milestones": milestones})


def subtask_to_dict(row):
    return {
        "id": row["id"],
        "ideaId": row["idea_id"],
        "title": row["title"],
        "startDate": row["start_date"],
        "targetDate": row["target_date"],
        "isActual": bool(row["is_actual"]),
        "sortOrder": row["sort_order"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


@app.get("/api/subtasks/bulk")
def list_all_subtasks():
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM subtasks ORDER BY idea_id, sort_order, id"
        ).fetchall()
    grouped = {}
    for r in rows:
        key = str(r["idea_id"])
        if key not in grouped:
            grouped[key] = []
        grouped[key].append(subtask_to_dict(r))
    return jsonify({"subtasksByIdea": grouped})


@app.get("/api/ideas/<int:idea_id>/subtasks")
def list_subtasks(idea_id):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM subtasks WHERE idea_id = ? ORDER BY sort_order, id",
            (idea_id,),
        ).fetchall()
    return jsonify({"subtasks": [subtask_to_dict(r) for r in rows]})


@app.post("/api/ideas/<int:idea_id>/subtasks")
@admin_required
def create_subtask(idea_id):
    payload = request.get_json(silent=True) or {}
    title = str(payload.get("title", "")).strip()
    if not title:
        return jsonify({"error": "Title is required"}), 400

    ts = now_iso()
    with get_conn() as conn:
        # Verify idea exists
        idea = conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        if not idea:
            return jsonify({"error": "Idea not found"}), 404

        cursor = conn.execute(
            """
            INSERT INTO subtasks (idea_id, title, start_date, target_date, is_actual, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                idea_id,
                title,
                str(payload.get("startDate", "")).strip() or None,
                str(payload.get("targetDate", "")).strip() or None,
                1 if payload.get("isActual") else 0,
                int(payload.get("sortOrder", 0)),
                ts,
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM subtasks WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return jsonify({"subtask": subtask_to_dict(row)}), 201


@app.patch("/api/subtasks/<int:subtask_id>")
@admin_required
def update_subtask(subtask_id):
    payload = request.get_json(silent=True) or {}
    updates = {}

    if "title" in payload and isinstance(payload["title"], str):
        t = payload["title"].strip()
        if not t:
            return jsonify({"error": "Title is required"}), 400
        updates["title"] = t
    if "startDate" in payload:
        updates["start_date"] = str(payload["startDate"]).strip() or None
    if "targetDate" in payload:
        updates["target_date"] = str(payload["targetDate"]).strip() or None
    if "isActual" in payload and isinstance(payload["isActual"], bool):
        updates["is_actual"] = 1 if payload["isActual"] else 0
    if "sortOrder" in payload:
        updates["sort_order"] = int(payload["sortOrder"])

    if not updates:
        return jsonify({"error": "No valid fields"}), 400

    updates["updated_at"] = now_iso()
    set_clause = ", ".join(f"{c} = ?" for c in updates.keys())
    values = list(updates.values()) + [subtask_id]

    with get_conn() as conn:
        cursor = conn.execute(f"UPDATE subtasks SET {set_clause} WHERE id = ?", values)
        if cursor.rowcount == 0:
            return jsonify({"error": "Subtask not found"}), 404
        row = conn.execute("SELECT * FROM subtasks WHERE id = ?", (subtask_id,)).fetchone()
    return jsonify({"subtask": subtask_to_dict(row)})


@app.delete("/api/subtasks/<int:subtask_id>")
@admin_required
def delete_subtask(subtask_id):
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM subtasks WHERE id = ?", (subtask_id,))
        if cursor.rowcount == 0:
            return jsonify({"error": "Subtask not found"}), 404
    return jsonify({"ok": True})


def note_to_dict(r):
    return {
        "id": r["id"],
        "content": r["content"],
        "authorEmail": r["author_email"],
        "pinnedDate": r["pinned_date"],
        "createdAt": r["created_at"],
    }


@app.get("/api/ideas/<int:idea_id>/notes")
def list_notes(idea_id):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, content, author_email, pinned_date, created_at FROM idea_notes WHERE idea_id = ? ORDER BY COALESCE(pinned_date, created_at) ASC",
            (idea_id,),
        ).fetchall()
    return jsonify({"notes": [note_to_dict(r) for r in rows]})


@app.post("/api/ideas/<int:idea_id>/notes")
@login_required
def create_note(idea_id):
    payload = request.get_json(silent=True) or {}
    content = str(payload.get("content", "")).strip()
    if not content:
        return jsonify({"error": "Content is required"}), 400
    ts = now_iso()
    with get_conn() as conn:
        idea = conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone()
        if not idea:
            return jsonify({"error": "Idea not found"}), 404
        pinned = str(payload.get("pinnedDate", "")).strip() or None
        cursor = conn.execute(
            "INSERT INTO idea_notes (idea_id, content, author_email, pinned_date, created_at) VALUES (?, ?, ?, ?, ?)",
            (idea_id, content, session.get("user_email"), pinned, ts),
        )
    return jsonify({"note": {"id": cursor.lastrowid, "content": content, "authorEmail": session.get("user_email"), "pinnedDate": pinned, "createdAt": ts}}), 201


@app.patch("/api/notes/<int:note_id>")
@admin_required
def update_note(note_id):
    payload = request.get_json(silent=True) or {}
    updates = {}
    if "pinnedDate" in payload:
        updates["pinned_date"] = str(payload["pinnedDate"]).strip() or None
    if "content" in payload and isinstance(payload["content"], str):
        c = payload["content"].strip()
        if c:
            updates["content"] = c
    if not updates:
        return jsonify({"error": "No valid fields"}), 400
    set_clause = ", ".join(f"{c} = ?" for c in updates.keys())
    values = list(updates.values()) + [note_id]
    with get_conn() as conn:
        cursor = conn.execute(f"UPDATE idea_notes SET {set_clause} WHERE id = ?", values)
        if cursor.rowcount == 0:
            return jsonify({"error": "Note not found"}), 404
    return jsonify({"ok": True})


@app.delete("/api/notes/<int:note_id>")
@admin_required
def delete_note(note_id):
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM idea_notes WHERE id = ?", (note_id,))
        if cursor.rowcount == 0:
            return jsonify({"error": "Note not found"}), 404
    return jsonify({"ok": True})


@app.get("/api/notes/feed")
@login_required
def notes_feed():
    limit = min(int(request.args.get("limit", 100)), 500)
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT n.id, n.idea_id, n.content, n.author_email, n.created_at,
                      i.title AS idea_title
               FROM idea_notes n
               JOIN ideas i ON i.id = n.idea_id
               ORDER BY n.created_at DESC
               LIMIT ?""",
            (limit,),
        ).fetchall()
    return jsonify({"notes": [
        {
            "id": r["id"],
            "ideaId": r["idea_id"],
            "ideaTitle": r["idea_title"],
            "content": r["content"],
            "authorEmail": r["author_email"],
            "createdAt": r["created_at"],
        }
        for r in rows
    ]})


@app.get("/api/notes/bulk")
def list_all_notes():
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, idea_id, content, author_email, pinned_date, created_at FROM idea_notes ORDER BY idea_id, COALESCE(pinned_date, created_at)"
        ).fetchall()
    grouped = {}
    for r in rows:
        key = str(r["idea_id"])
        if key not in grouped:
            grouped[key] = []
        grouped[key].append(note_to_dict(r))
    return jsonify({"notesByIdea": grouped})


@app.get("/api/dependencies/bulk")
def list_all_dependencies():
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, from_subtask_id, to_subtask_id FROM subtask_dependencies"
        ).fetchall()
    return jsonify({"dependencies": [{"id": r["id"], "fromSubtaskId": r["from_subtask_id"], "toSubtaskId": r["to_subtask_id"]} for r in rows]})


@app.post("/api/dependencies")
@admin_required
def create_dependency():
    payload = request.get_json(silent=True) or {}
    from_id = payload.get("fromSubtaskId")
    to_id = payload.get("toSubtaskId")
    if not from_id or not to_id:
        return jsonify({"error": "fromSubtaskId and toSubtaskId required"}), 400
    ts = now_iso()
    with get_conn() as conn:
        cursor = conn.execute(
            "INSERT INTO subtask_dependencies (from_subtask_id, to_subtask_id, created_at) VALUES (?, ?, ?)",
            (from_id, to_id, ts),
        )
    return jsonify({"dependency": {"id": cursor.lastrowid, "fromSubtaskId": from_id, "toSubtaskId": to_id}}), 201


@app.delete("/api/dependencies/<int:dep_id>")
@admin_required
def delete_dependency(dep_id):
    with get_conn() as conn:
        cursor = conn.execute("DELETE FROM subtask_dependencies WHERE id = ?", (dep_id,))
        if cursor.rowcount == 0:
            return jsonify({"error": "Not found"}), 404
    return jsonify({"ok": True})


@app.get("/api/tags")
def list_tags():
    with get_conn() as conn:
        rows = conn.execute("SELECT tags FROM ideas WHERE tags IS NOT NULL AND tags != '[]'").fetchall()

    all_tags = set()
    for row in rows:
        try:
            tags = json.loads(row["tags"])
            if isinstance(tags, list):
                all_tags.update(t for t in tags if isinstance(t, str))
        except (TypeError, json.JSONDecodeError):
            pass

    return jsonify({"tags": sorted(all_tags)})


@app.get("/api/filters")
@login_required
def list_filters():
    user_id = session.get("user_id")
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT id, name, filter_config, created_at FROM saved_filters WHERE user_id = ? ORDER BY name",
            (user_id,),
        ).fetchall()

    filters = []
    for row in rows:
        try:
            config = json.loads(row["filter_config"])
        except (TypeError, json.JSONDecodeError):
            config = {}
        filters.append({
            "id": row["id"],
            "name": row["name"],
            "filterConfig": config,
            "createdAt": row["created_at"],
        })
    return jsonify({"filters": filters})


@app.post("/api/filters")
@login_required
def create_filter():
    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name", "")).strip()
    filter_config = payload.get("filterConfig")

    if not name:
        return jsonify({"error": "Filter name is required"}), 400
    if not isinstance(filter_config, dict):
        return jsonify({"error": "filterConfig must be an object"}), 400

    user_id = session.get("user_id")
    ts = now_iso()

    with get_conn() as conn:
        cursor = conn.execute(
            """
            INSERT INTO saved_filters (user_id, name, filter_config, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (user_id, name, json.dumps(filter_config), ts),
        )
        return jsonify({
            "filter": {
                "id": cursor.lastrowid,
                "name": name,
                "filterConfig": filter_config,
                "createdAt": ts,
            }
        }), 201


@app.delete("/api/filters/<int:filter_id>")
@login_required
def delete_filter(filter_id):
    user_id = session.get("user_id")
    with get_conn() as conn:
        cursor = conn.execute(
            "DELETE FROM saved_filters WHERE id = ? AND user_id = ?",
            (filter_id, user_id),
        )
        if cursor.rowcount == 0:
            return jsonify({"error": "Filter not found"}), 404
    return jsonify({"ok": True})


@app.get("/api/whiteboard/<int:idea_id>")
def get_whiteboard_state(idea_id):
    with get_conn() as conn:
        if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
            return jsonify({"error": "Idea not found"}), 404
        row = conn.execute(
            "SELECT tile_data, connections, excalidraw, updated_at FROM whiteboard_state WHERE idea_id = ?",
            (idea_id,),
        ).fetchone()
    if not row:
        return jsonify({"state": None})
    return jsonify({"state": {
        "tile_data":   row["tile_data"],
        "connections": row["connections"],
        "excalidraw":  row["excalidraw"],
        "updated_at":  row["updated_at"],
    }})


@app.post("/api/whiteboard/<int:idea_id>")
@login_required
def save_whiteboard_state(idea_id):
    payload    = request.get_json(silent=True) or {}
    tile_data  = payload.get("tile_data",   "[]")
    conns      = payload.get("connections", "[]")
    excalidraw = payload.get("excalidraw",  "{}")
    ts = now_iso()
    with get_conn() as conn:
        if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
            return jsonify({"error": "Idea not found"}), 404
        conn.execute(
            """
            INSERT INTO whiteboard_state (idea_id, tile_data, connections, excalidraw, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(idea_id) DO UPDATE SET
                tile_data   = excluded.tile_data,
                connections = excluded.connections,
                excalidraw  = excluded.excalidraw,
                updated_at  = excluded.updated_at
            """,
            (idea_id, tile_data, conns, excalidraw, ts),
        )
    return jsonify({"ok": True, "updated_at": ts})


@app.post("/api/ideas/<int:idea_id>/images")
@login_required
def upload_idea_image(idea_id):
    with get_conn() as conn:
        if not conn.execute("SELECT id FROM ideas WHERE id = ?", (idea_id,)).fetchone():
            return jsonify({"error": "Idea not found"}), 404
    file = request.files.get("image")
    if not file or not file.filename:
        return jsonify({"error": "No file provided"}), 400
    if not allowed_file(file.filename):
        return jsonify({"error": "File type not allowed"}), 400
    ext = Path(file.filename).suffix.lower()
    safe_name = secure_filename(f"{idea_id}_{uuid.uuid4().hex}{ext}")
    file.save(UPLOAD_DIR / safe_name)
    ts = now_iso()
    with get_conn() as conn:
        conn.execute(
            "INSERT INTO idea_images (idea_id, file_name, original_name, created_at) VALUES (?, ?, ?, ?)",
            (idea_id, safe_name, file.filename, ts),
        )
    return jsonify({"url": f"/uploads/{safe_name}", "file_name": safe_name}), 201


@app.get("/whiteboard/<int:idea_id>")
def whiteboard_page(idea_id):
    with get_conn() as conn:
        idea = conn.execute("SELECT id, title FROM ideas WHERE id = ?", (idea_id,)).fetchone()
    if not idea:
        return "Idea not found", 404
    editable = bool(session.get("user_id") and current_role() == "admin")
    return render_template(
        "whiteboard.html",
        idea_id=idea_id,
        idea_title=idea["title"],
        editable=editable,
        app_root=request.script_root,
    )


if __name__ == "__main__":
    init_db()
    port = int(os.getenv("TCF_DASHBOARD_PORT", 5066))
    host = os.getenv("TCF_DASHBOARD_HOST", "0.0.0.0")
    app.run(debug=True, host=host, port=port)
else:
    init_db()
