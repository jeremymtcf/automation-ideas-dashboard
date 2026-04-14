# Timeline Schedule View

**Date:** 2026-04-14
**Status:** Approved

## Overview

Add a horizontally scrollable timeline view as an alternative to the kanban board. A segmented toggle (Board / Timeline) in the filter bar switches between views. The timeline shows each idea as a horizontal bar spanning its start_date → target_date, or as a dot at its created_at date if no schedule dates are set. A vertical "today" marker anchors the view. The timeline is scrollable/pannable showing 6 months at a time.

## No Backend Changes

All required data (`start_date`, `target_date`, `created_at`) already exists in the API responses. This is purely a frontend feature.

## Files Changed

| File | Change |
|------|--------|
| `static/shared.js` | Add `renderTimeline()` function |
| `static/shared.js` | Modify `createFilterBar()` to add Board/Timeline toggle, emit `viewMode` in state |
| `static/styles.css` | Add timeline CSS |
| `static/board.js` | Check `filterState.viewMode` in refresh, call `renderTimeline` or `renderBoard` |
| `static/dashboard.js` | Same view mode handling |

## View Toggle

Segmented control added to filter bar Row 1, between search input and Group By dropdown:

```
[Search...                    ] [Board|Timeline] [Group by ▾] [Filters ▾]
```

- Default: "Board"
- When "Timeline" is active, the "Group by" dropdown is hidden (not applicable)
- The toggle emits `viewMode: "board" | "timeline"` in the filter state object
- Filters (search, status, priority, etc.) still apply to what's visible in the timeline

## renderTimeline(container, ideas, options)

### Parameters

- `container`: DOM element to render into (same `#board` element used by kanban)
- `ideas`: filtered array of idea objects
- `options.onCardClick`: callback when a row/bar is clicked (opens lightbox)
- `options.editable`: boolean (not used by timeline — included for interface consistency)

### Layout Structure

```
┌──────────────────────────────────────────────────────────────────┐
│ IDEA LABELS          │ FEB    MAR    APR    MAY    JUN    JUL    │
│ (fixed left column)  │ (scrollable calendar area)               │
├──────────────────────┼───────────────────────────────────────────┤
│ QA QC Bot       [●]  │         ████████████████                  │
│ Revit Bot       [●]  │              ███████████████████          │
│ RFP Listener    [●]  │    ●                                     │
│ Bluebeam Mover  [●]  │                    ██████████             │
│ Image Upscaler  [●]  │  ●                                       │
│                       │                          ▼ TODAY         │
└──────────────────────┴───────────────────────────────────────────┘
```

### Left Column (fixed, ~200px)

- Idea title, truncated with ellipsis if long
- Priority color dot (small circle using priority pill colors)
- Entire row is clickable → opens lightbox
- Cursor: pointer

### Calendar Area (scrollable)

- **Month headers**: row at top with month abbreviation + year labels, positioned at the 1st of each month
- **Week grid lines**: subtle vertical lines (`var(--border)`) every Monday
- **Today marker**: vertical dashed line in amber (`var(--accent)`), 1px wide
- **Bars**: horizontal rectangles colored by status (`STATUS_COLORS`), spanning start_date → target_date, with rounded ends (4px radius), height ~20px, vertically centered in the row
- **Dots**: 8px circles at created_at position, colored `var(--muted)`, for ideas without start_date/target_date

### Time Axis

- **Scale**: 3px per day (~550px per 6 months)
- **Range start**: minimum of (1 month before today) and (earliest created_at across all ideas)
- **Range end**: maximum of (6 months after today) and (latest target_date across all ideas)
- **Total pixel width**: (range end - range start in days) × 3

### Scroll Behavior

- Horizontal scroll via `overflow-x: auto` on the calendar area
- On initial render, auto-scroll so "today" sits ~25% from the left edge of the viewport
- Mouse wheel scrolls horizontally when hovering over the timeline (standard browser behavior with overflow-x)

### Row Ordering

1. Scheduled ideas first (those with start_date), sorted by start_date ascending
2. Unscheduled ideas after (no start_date), sorted by created_at descending

### Interaction

- **Hover bar/dot**: show tooltip with idea title, status label, and date range (or "Unscheduled" for dots)
- **Click row or bar**: calls `onCardClick(idea)` → opens lightbox
- **Hover row**: subtle background highlight (`var(--surface-2)`)

### Empty State

If no ideas match filters, show the same "No ideas match your current filters" empty state used by the board view.

## CSS Classes

| Class | Purpose |
|-------|---------|
| `.timeline-wrapper` | Outer container, flex layout |
| `.timeline-labels` | Fixed left column with idea names |
| `.timeline-label-row` | One row in the label column |
| `.timeline-label-title` | Truncated idea title |
| `.timeline-label-dot` | Priority color indicator |
| `.timeline-scroll` | Scrollable right area |
| `.timeline-header` | Month headers row |
| `.timeline-month` | Individual month label |
| `.timeline-grid` | The area containing bars, dots, and grid lines |
| `.timeline-row` | One horizontal row in the grid |
| `.timeline-bar` | Scheduled idea bar |
| `.timeline-dot` | Unscheduled idea dot |
| `.timeline-today` | Vertical today marker line |
| `.timeline-week-line` | Subtle vertical week separator |

## Styling

All styles follow the existing dark theme:
- Background: `var(--surface)` for the panel, `var(--surface-2)` for rows
- Alternating row backgrounds for readability (even rows slightly lighter)
- Bar colors from `STATUS_COLORS` with slight transparency for overlap visibility
- Bars have `border-radius: 4px` and `height: 20px`
- Today line: `border-left: 2px dashed var(--accent)`
- Month headers: `font-family: var(--font-mono)`, uppercase, `var(--muted)` color
- Row height: 36px
- Hover highlight on rows: `var(--surface-3)` background
