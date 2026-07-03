# Submittal Triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Submittal Review Triage app per `docs/superpowers/specs/2026-07-03-submittal-triage-design.md` — spec-section requirement extraction, submittal analysis, requirement-by-requirement comparison with citations, and a human review UI that drafts (never issues) the review action.

**Architecture:** New standalone repo `submittal-triage`. Flask + SQLite + vanilla JS ES modules, mirroring the automation-ideas-dashboard conventions. Five-stage pipeline (intake → spec parse → submittal analysis → compare → report); stages 2–4 call the Anthropic API with tool-forced JSON, stage 5 is deterministic. Phases 1–2 are CLI + pipeline only (no web UI) so the core is provable before any frontend exists.

**Tech Stack:** Python 3.11+, Flask, SQLite, PyMuPDF (fitz), anthropic SDK, pytest, PDF.js (vendored), Jinja2 templates.

**Working environment note:** Phases 1–2 need real fixture documents (a few sanitized spec sections + submittal PDFs from past projects). Gather these before starting — the eval harness is built in Phase 1 and everything else is measured against it.

---

## Phase 1 — Skeleton, intake, and the eval harness

- [ ] **Task 1.1: Repo scaffold.** New repo `submittal-triage`: `app.py` (empty Flask shell), `pipeline/` package (`__init__.py`, `intake.py`, `spec_parse.py`, `analyze.py`, `compare.py`, `report.py`), `llm.py` (single Anthropic wrapper: model from `TRIAGE_MODEL` env, temperature 0, tool-forced JSON with schema validation + one retry), `db.py` (connection + schema creation for all tables in the spec), `cli.py` (Typer), `requirements.txt` (`Flask`, `PyMuPDF`, `anthropic`, `typer`, `pytest`), `.gitignore` (db, uploads, fixtures with real client data if not sanitized), `README.md`.

- [ ] **Task 1.2: Intake stage.** `pipeline/intake.py`: accept a PDF path → per-page records `{page_no, text, text_density, needs_vision}`. Threshold: pages under ~200 extractable chars/page are `needs_vision=True` and rendered to PNG at 150 DPI via PyMuPDF. Unit tests with a text PDF and an image-only PDF fixture.

- [ ] **Task 1.3: Fixture set + eval harness.** `tests/fixtures/<case_name>/` each containing `spec.pdf`, `submittal.pdf`, `expected_findings.json` (hand-written: requirement key → expected verdict). `tests/test_eval.py`: runs the full pipeline per case, scores verdict agreement, prints a per-case table, asserts score ≥ recorded baseline in `tests/eval_baseline.json`. Start with 3 cases; grow to 5–10 during Phase 2. **This task blocks all prompt work.**

## Phase 2 — The pipeline (CLI-first)

- [ ] **Task 2.1: Spec parse (stage 2).** `pipeline/spec_parse.py`: spec section pages → `requirements_json` per the schema in the design spec. Prompt lives in `pipeline/prompts/spec_parse.md`. Persist to `spec_sections` with status `extracted`. CLI: `triage spec add <pdf> --project X --csi "07 62 00"`.

- [ ] **Task 2.2: Submittal analysis (stage 3).** `pipeline/analyze.py`: package pages (text + vision pages, chunked ~15 pages/call) → inventory JSON (products, models, claims, doc types, page map) merged across chunks. Persist to `submittals.inventory_json`. CLI: `triage submittal add <pdf> --project X --section <id> --number "07 62 00-001"`.

- [ ] **Task 2.3: Compare (stage 4).** `pipeline/compare.py`: requirements + inventory (+ excerpt retrieval for cited pages) → one finding per requirement key: verdict, detail, citation_pages, confidence. Findings below `CONFIDENCE_THRESHOLD` (default 0.75) are downgraded to `undeterminable`. Every `met` verdict without a citation is rejected and retried once, then downgraded. Persist to `findings`.

- [ ] **Task 2.4: Report (stage 5, deterministic).** `pipeline/report.py`: findings → suggested action per the design-spec decision table + stamp-comment draft assembled from deviation/missing detail strings (template, not LLM). Persist to `reviews`. CLI: `triage run <submittal_id>` executes stages and prints the triage report as rich terminal output + writes `report.md`.

- [ ] **Task 2.5: Eval to baseline.** Grow fixtures to ≥5 cases spanning: clean approval, substitution deviation, missing warranty, scanned package, wrong-section submittal. Iterate prompts until eval is stable; record baseline. Commit baseline file.

## Phase 3 — Web UI

- [ ] **Task 3.1: Auth + shell.** Port the dashboard's login/session/admin pattern (`users`, `audit_logs`, `@login_required`). Base templates + `static/styles.css` seeded from the dashboard's design language.

- [ ] **Task 3.2: Project view.** Submittal log table: number, section, title, `pipeline_status` chips, due-date countdown, suggested action. Background pipeline execution via a simple thread-per-job + status polling endpoint (`GET /api/submittals/<id>/status`) — no task queue in v1.

- [ ] **Task 3.3: Upload/intake screen.** Drop PDF → pick project/section → creates submittal, queues pipeline. If no section chosen, stage 3 suggests one; user confirms before compare runs.

- [ ] **Task 3.4: Spec section view.** Render `requirements_json` as an editable checklist; edits PATCH the JSON; "Verify" sets status `verified` + `verified_by`. Verified sections show a badge in the triage view.

- [ ] **Task 3.5: Triage view.** Vendored PDF.js viewer left; findings list right, grouped ✅/⚠️/❌/❓, citation click → viewer jumps to page; confirm/override per finding (`reviewer_verdict`, `reviewer_note`); suggested action + editable stamp comment below; all overrides audit-logged.

## Phase 4 — Export + hardening

- [ ] **Task 4.1: Export.** `GET /api/reviews/<id>/export.pdf` — HTML-template-rendered report PDF (header, findings table with citations, final action, stamp comment, reviewer/date, tool-assisted disclosure line). Plus copy-to-clipboard stamp comment. Export requires `final_action` set by the reviewer.

- [ ] **Task 4.2: Error surfaces.** Pipeline failures land as `pipeline_status='error'` with a stored reason, visible + retryable in the UI. Unreadable pages listed in the report as "unread pages" — never silently dropped.

- [ ] **Task 4.3: Pilot prep.** Seed script, `README` runbook (env vars: `ANTHROPIC_API_KEY`, `TRIAGE_MODEL`, `CONFIDENCE_THRESHOLD`), and a one-page reviewer guide stating the tool's stance: it pre-reads and drafts; the architect reviews and decides.

---

## Sequencing rationale

The pipeline is the product; the UI is a skin. Phases 1–2 produce a demoable CLI (`triage run` on a real submittal prints the triage report) with a measurable accuracy baseline — that's the go/no-go checkpoint before investing in frontend work. If stage-4 verdict quality isn't convincing on real fixtures by end of Phase 2, stop and re-scope rather than proceeding to UI.
