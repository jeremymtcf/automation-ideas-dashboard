# Submittal Review Triage — Design Spec
**Date:** 2026-07-03
**Project:** submittal-triage (new standalone app; spec lives in automation-ideas-dashboard for handoff)

---

## Problem

Submittal review is the CA bottleneck. Every submittal is fundamentally a document-comparison task: *does what the contractor sent match what the spec section requires?* Today that means a reviewer manually cross-reading a vendor PDF against Part 1 (submittal requirements) and Part 2 (products) of the relevant CSI section — 20–60 minutes each, hundreds per project, deadline-driven (contract-mandated turnaround, typically 10–14 days).

Most of that time is retrieval and checklist work, not judgment. The judgment — approve, approve-as-noted, revise-and-resubmit — belongs to the architect and stays with the architect.

## What It Does

1. **Ingests a spec section** (PDF or DOCX) once per project and extracts a structured requirement checklist: required submittal types (product data, shop drawings, samples, certifications, warranties, LEED docs), specified products/manufacturers, and performance criteria (ratings, gauges, finishes, standards like ASTM/UL references).
2. **Ingests a submittal package** (PDF — vendor cut sheets, shop drawings, cover sheets, often scanned) and identifies what it actually contains: products, model numbers, claimed performance data, which spec section(s) it addresses.
3. **Compares** requirement-by-requirement and renders a verdict per line item:
   - ✅ **Met** — requirement satisfied, with a citation to the submittal page
   - ⚠️ **Deviation** — something is provided but doesn't match (substitution, wrong rating, different finish)
   - ❌ **Missing** — required item not present in the package
   - ❓ **Not determinable** — needs human eyes (flagged, never guessed)
4. **Drafts the review artifact**: a triage report, a suggested action (Approved / Approved as Noted / Revise & Resubmit / Rejected / For Record Only), and draft stamp-comment language the reviewer can edit.
5. **Human review UI**: side-by-side submittal PDF and checklist; reviewer confirms/overrides each finding, edits the comment, and exports.

**Non-negotiable stance:** the tool never issues a review action. It pre-reads, pre-checks, and drafts. The architect decides. Every finding carries a page-level citation so verification is one click, and the export footer states the review was architect-performed, tool-assisted.

---

## Architecture

Same stack as the ideas dashboard so it's instantly familiar: **Flask + SQLite + vanilla JS ES modules + Jinja2**, single `app.py` to start. New repo `submittal-triage` on desktop; this spec and plan are the handoff.

### Pipeline (the core)

Five stages, each independently testable and re-runnable, orchestrated per-submittal as a background job with status persisted to SQLite:

```
[1] INTAKE      PDF upload → page split → per-page text extraction (PyMuPDF).
                Pages with low text density are treated as scans → rendered to
                images for vision analysis instead of text.

[2] SPEC PARSE  (once per spec section, cached) LLM extracts a structured
                requirements JSON from the section: submittal requirements
                (Part 1), products/manufacturers (Part 2), execution criteria
                that appear in submittal-relevant form. Human can edit the
                extracted checklist — edits persist and mark the section
                "verified".

[3] SUBMITTAL   LLM reads the submittal package (text + page images) and
    ANALYSIS    produces a structured inventory: products found, model numbers,
                performance claims, document types present, page map.

[4] COMPARE     LLM receives requirements JSON + submittal inventory JSON
                (+ targeted page excerpts) and emits per-requirement verdicts
                with citations and confidence. Anything below the confidence
                threshold is downgraded to "not determinable".

[5] REPORT      Deterministic (no LLM): render verdicts into the triage report,
                compute the suggested action from verdict counts (any ❌/⚠️ on
                a mandatory item → Revise & Resubmit suggested), assemble draft
                stamp comment from deviation/missing findings.
```

### LLM

- **Provider:** Anthropic API. Default model `claude-sonnet-5` for stages 2–4; single config knob (`TRIAGE_MODEL` env var) to trade cost/quality. All calls use structured output (tool-forced JSON) — no free-text parsing.
- **PDFs:** prefer locally extracted text (cheap, fast); fall back to page images through the vision path for scanned pages. Never ship the whole package in one call — stage 3 chunks by page group.
- **Privacy:** API calls only, no training on inputs (standard Anthropic API terms); documents themselves stay on the local machine/server. This matches the firm's stated keep-data-in-house preference while staying practical — a fully local model is out of scope for v1 but the provider call sits behind one module (`llm.py`) so it's swappable.
- **Determinism guardrails:** temperature 0, JSON schema validation on every response with one retry, and the confidence-threshold downgrade in stage 4. The tool must earn trust by saying "I don't know" often at first.

### Data Model (SQLite)

```sql
projects            id, name, number, created_at
spec_sections       id, project_id, csi_number, title, source_file,
                    requirements_json, status ('extracted'|'verified'),
                    extracted_at, verified_by, updated_at
submittals          id, project_id, spec_section_id, submittal_number, rev,
                    title, contractor, received_date, due_date, source_file,
                    page_count, pipeline_status
                    ('queued'|'parsing'|'analyzing'|'comparing'|'ready'|'error'),
                    inventory_json, created_at, updated_at
findings            id, submittal_id, requirement_key, verdict
                    ('met'|'deviation'|'missing'|'undeterminable'),
                    detail, citation_pages, confidence,
                    reviewer_verdict, reviewer_note, reviewed_at
reviews             id, submittal_id, suggested_action, final_action,
                    stamp_comment_draft, stamp_comment_final,
                    reviewer_email, exported_at, created_at
users               id, email, password_hash, role, created_at   -- same pattern as dashboard
audit_logs          id, actor_email, action, target_type, target_id,
                    details, created_at                           -- same pattern as dashboard
```

`requirements_json` shape (per spec section):
```json
{
  "submittal_requirements": [
    {"key": "pd-01", "type": "product_data", "text": "Product data for each type of ...", "mandatory": true}
  ],
  "products": [
    {"key": "pr-01", "description": "Sheet metal flashing", "basis_of_design": "...",
     "acceptable_manufacturers": ["..."], "criteria": [
       {"key": "pr-01-c1", "text": "24 ga. galvanized steel min.", "standard": "ASTM A653"}
     ]}
  ]
}
```

### UI (four screens, v1)

1. **Project view** — submittal log table: number, section, title, status chips, due-date countdown, suggested action. This is the landing page and the daily driver.
2. **Spec section view** — extracted requirement checklist, inline-editable; "verify" button locks it as reviewed ground truth for that section.
3. **Triage view** (the heart) — left: embedded PDF viewer (PDF.js) that jumps to cited pages; right: findings list grouped by verdict, each with confirm/override controls and a note field; bottom: suggested action + editable stamp comment; **Export** button.
4. **Upload/intake** — drop a submittal PDF, pick project + spec section (or let stage 3 suggest the section and confirm), enter submittal number/rev.

Reuse the dashboard's visual language (styles.css conventions, status chips, lightbox patterns) so the two apps feel like siblings.

### Export (v1)

- Triage report as PDF (rendered from an HTML template) containing: header block, findings table with citations, final action, stamp comment, reviewer name/date, and the tool-assisted disclosure line.
- Stamp comment as clipboard-ready text for pasting into Bluebeam/Procore/Newforma.
- Direct platform integrations (Procore/Newforma APIs, email intake) are explicitly **v2** — v1 wins by being the pre-read step before whatever stamping workflow already exists.

---

## Suggested-Action Logic (deterministic, stage 5)

| Condition | Suggested action |
|---|---|
| All mandatory requirements Met | Approved |
| Only minor deviations (reviewer-configurable set), nothing Missing | Approved as Noted |
| Any mandatory Missing or major Deviation | Revise & Resubmit |
| Submittal doesn't match any requirement in the section | Rejected / wrong section — flag |
| Section marks item "informational only" | For Record Only |
| Any finding Undeterminable | Suggestion shown with an explicit "pending N unverified items" badge |

The reviewer always sets `final_action`; the suggestion is never auto-applied.

---

## Risks & Mitigations

- **Hallucinated compliance** (worst failure mode: tool says Met, it isn't). Mitigations: citations mandatory for every Met verdict; confidence threshold; stage 4 prompt instructs "when uncertain, undeterminable"; eval set (below) gates prompt changes.
- **Scanned/garbage PDFs.** Vision path per page; if a page yields nothing, it's listed as "unread page" in the report rather than silently skipped.
- **Spec sections vary wildly between master specs.** Stage 2 output is human-editable and verifiable — the tool proposes, the spec writer confirms. Verified sections become reusable across submittals and (same master spec) across projects.
- **Liability optics.** Tool-assisted disclosure line on exports; audit log records every override; the architect's final action is always a human act in the UI.

## Evaluation Harness (built in Phase 1, not later)

A `tests/fixtures/` folder with 5–10 real (sanitized) spec-section + submittal pairs and a hand-written expected-findings JSON for each. `pytest` runs the pipeline against fixtures and scores verdict accuracy. **No prompt change ships without the eval passing at or above the previous score.** This is the single most important engineering decision in the project.

## Out of Scope (v1)

- Procore/Newforma/email intake integrations
- Shop-drawing dimensional checking (drawings get inventoried and routed, not dimension-verified)
- Sample and physical-mockup submittals (logged, marked "physical — manual review")
- Multi-firm/multi-tenant auth
- Local/self-hosted LLM
