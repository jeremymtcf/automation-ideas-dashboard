# TCF Automation Intake Dashboard

A lightweight workflow for collecting and triaging AI automation ideas from TCF employees.

## Current workflow

- Public intake form at `/`
- Intake includes a direct link: "See what other ideas we're working on"
- After submit, users are redirected to view-only board at `/board`
- Admin/editor users sign in at `/login`
- Editable admin dashboard lives at `/dashboard`

## Intake behavior

- `submitter_name` is required
- All other intake fields are optional
- Optional image uploads supported

## User management protocol (admin)

From the admin dashboard, admins can:

- Add users (`viewer` or `admin`)
- Reset user passwords
- Change user roles
- Deactivate or reactivate users

Rules:

- Passwords must be at least 8 characters
- Inactive users cannot log in
- You cannot deactivate your own account
- System prevents removing/deactivating the last active admin

## Audit logging

Administrative actions are recorded and shown in dashboard audit logs.

Included actions:

- user created
- password reset
- role changed
- user deactivated/reactivated
- idea updates
- card style updates

## Card color controls

Admins can change card colors and choose color grouping mode:

- Group by `priority`
- Group by `status`

The same color scheme is applied to:

- admin dashboard (`/dashboard`)
- view-only board (`/board`)

## Run locally

```bash
cd /home/marcie/automation-ideas-dashboard
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open:

- Intake form: `http://localhost:5055/`
- View-only board: `http://localhost:5055/board`
- Admin login: `http://localhost:5055/login`
- Admin dashboard: `http://localhost:5055/dashboard`

## Auth configuration

The app auto-seeds one admin user on startup.

Defaults:

- email: `admin@tcf.local`
- password: `change-this-admin-password`

Override with env vars before starting app:

```bash
export TCF_ADMIN_EMAIL="your-admin@company.com"
export TCF_ADMIN_PASSWORD="strong-password"
export TCF_DASHBOARD_SECRET_KEY="long-random-secret"
python app.py
```

## API

- `POST /api/ideas` - public submit idea
- `GET /api/public-ideas` - public view-only board data
- `GET /api/ideas` - authenticated list ideas
- `PATCH /api/ideas/<id>` - admin-only update idea fields
- `GET /api/card-style` - public card style config
- `PATCH /api/card-style` - admin-only card style update
- `GET /api/users` - admin-only list users
- `POST /api/users` - admin-only add user
- `PATCH /api/users/<id>/password` - admin-only reset password
- `PATCH /api/users/<id>/role` - admin-only role update
- `PATCH /api/users/<id>/active` - admin-only activate/deactivate user
- `GET /api/audit-logs` - admin-only audit feed
- `GET /api/roadmap-feed` - authenticated normalized feed

## Notes

- Data is stored in `ideas.db` (SQLite) in the project root.
- Uploaded images are stored in `uploads/`.
