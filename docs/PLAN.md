# Implementation plan

Source: [ideas specification](https://github.com/jschell/Ideas-for-projects/blob/main/family-kitchen-planner/README.md), captured at blob `7b2d52272bb0acaa14b172bf0f1758b5a90d1fb1`. The full source is preserved in requirements.md.

## Stages

- [x] 1. Domain model and contracts: gatherings, serving occasions, dish instances, dependent steps, physical resources, people, holding, local dates and time zones.
- [x] 2. Scheduling: backward placement across all dishes/days, explicit holding rules, equipment/person constraints, adjustable overage and overrides, independent validation and actionable conflicts.
- [x] 3. Mobile interface: event/menu setup, dish/step editor, equipment, assignments, chronological schedule, resource timeline, print and reusable examples.
- [x] 4. Local persistence and transfer: IndexedDB, schema validation, revisions across tabs, visible save state, export and previewed copy/replace import.
- [x] 5. Cooking: absolute recipe deadlines, progress, overdue/next actions, pinned work and preview/accept replanning.
- [x] 6. PWA: manifest/icons, offline readiness, scoped versioned asset cache, explicit updates, GitHub Pages workflow and CI.
- [x] 7. Verification: scheduler/time/transfer tests; browser integration including offline, import/export, concurrency, print and mobile layout; review against every source requirement.

## Scope decisions

One gathering can contain many serving occasions and dishes. All resources are physical instances with exclusive reservations in v1; duplicating an oven adds capacity explicitly. Optional oven sharing is intentionally conservative: no implicit sharing. A dish template can be duplicated for another serving occasion. Per-dish dependencies use explicit step IDs; a dependency on another dish is an optional additional predecessor. Recipe durations remain separate from padded reservations. Cook availability and appliance availability use start/end windows. Overnight resource occupation must be represented explicitly by dependent holding steps.

The scheduling search is bounded. Its failure states distinguish invalid inputs, conflicts with fixed work, no solution in the supported horizon and search-limit exhaustion. Actual work is never moved by replanning. The app provides no background-alarm guarantee. Browser lock/suspension behavior and real family menu entry effort require human/device validation and must remain honestly tracked.

## Delivery

Publish application code only in this repository. No household plans are committed or uploaded. Use JSON exports for backup/transfer. No account or backend. Checkpoints will be committed as stages complete.

## Current verification

- 23 Node tests pass, including 50 varied complete menus checked independently.
- 13 Chromium browser scenarios pass: mobile/desktop layout, editor workflows, offline scheduling, persistence, safe import/export, print, stale revisions, quota failure, corrupt-record recovery, worker errors, timers and explicit PWA updates.
- CI runner pinned to ubuntu-24.04 because the pinned Playwright release does not support the moving ubuntu-latest (26.04) image. PR CI and Pages deployment are checked separately at delivery.
- Real iPhone locked/background/closed alarm behavior, install UX and family menu-entry effort remain explicit manual acceptance checks.

## Follow-up: meal blocks and both start times

- [x] One-date/daily named activity blocks in the gathering's local time zone, including overnight blocks.
- [x] Family attention, whole-kitchen and selected cook/appliance scopes; explicit per-step attention.
- [x] Scheduler and verifier enforce blocks, including unattended cooking handoffs, without expanding holding limits.
- [x] Prominent first task in the accepted plan and earliest complete feasible start alternative, with bounded-search qualification.
- [x] Review/accept the earlier plan; persist, export/import, print and cache the new features offline.
- [x] Extended model/browser tests: 36 model tests and 15 Chromium scenarios pass.
- Delivery: GitHub CI, merge and Pages rollout are verified at release.
