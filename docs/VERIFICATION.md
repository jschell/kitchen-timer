# Verification record

## Automated checks

- `npm run check`: module syntax, relative manifest paths, content-hashed service worker version.
- `npm test`: 36 tests pass. Includes varied menus (50 deterministic combinations) verified independently, exact allowance arithmetic, gap/holding constraints, exclusive multicooker modes, multi-day deadlines, make-ahead storage/reheat chains, resource/person availability, dependency cycles, extra dependencies, fixed actual/pinned work, replan bounds, search exhaustion, DST gaps/repeats, schema/reference rejection and timer restoration.
- Chromium integration: 15 browser scenarios pass at the real `/kitchen-timer/` subpath. Tests exercise editor changes, multi-step dishes, zero defaults/overrides, accepted plans, reload, filtering, appliance reservations, offline worker operation, exports/imports including an empty browser, literal hostile HTML names, save failure, competing tabs, atomic stale-revision rejection, recipe timers/progress/replanning, print CSS, 320/375/768/1280px layout, corrupt local records, worker failure and explicit service worker updates preserving IndexedDB/progress.
- Desktop and 375px screenshots inspected; quick serving-time/buffer and schedule actions added near the top for phone use.

Local Chromium binary obtained from a development-only temporary npm installation because the environment's Chromium launcher pointed to a missing binary and the Playwright download endpoint was unavailable. No temporary browser dependency is shipped or required by the app. GitHub Actions uses the pinned Playwright package on ubuntu-24.04 with its supported Chromium install.

## Requirement coverage

| Requirement | Implementation / evidence |
|---|---|
| Many dishes, one or several days and serving times | Gathering + serving occasions + per-dish override; model and browser tests |
| Limited physical appliances, modes, multiple ovens | Exclusive resource IDs, descriptive mode/temperature; duplicate equipment entries add capacity |
| Holding limits, occupied holding equipment, make-ahead and reheating | Explicit consecutive steps and final finish-to-serving rule; held-oven and rest-off-oven tests |
| Adjustable fixed and proportional overage | Event defaults, per-appliance/per-step overrides, zero inheritance, non-compounding calculation; 230-minute example |
| Assign family cooks / capacity | Optional per-step person and availability windows, collision checks |
| Backward global plan, explain conflicts | Worker search + independent verifier; complete preview or issues, no partial success |
| Preview changed starts, preserve actual/pinned work | Explicit accept step; prior plan marked stale after changes; fixed-progress tests |
| Recipe timers, late work and restart restoration | Absolute start/deadline; recipe check prompt excludes allowance; overdue start/timer indicators |
| Local saves and multi-tab protection | IndexedDB transactional revisions and broadcast/focus detection; failure/export/recovery cases tested |
| Export/import, copy, reuse and print | Versioned JSON preview; explicit replace with revision check; copy resets progress/pins; print switches to full checklist |
| PWA, offline status, update control | Manifest/icons + full scoped shell cache, MessageChannel readiness check, user-accepted activation, IndexedDB unaffected |
| GitHub Pages from Actions | Test gate followed by official configure/upload/deploy Pages actions; app-only artifact |
| Starter example without losing real plans | A separate saved gathering with its own ID; switch back using gathering selector |

## Deliberate first-release constraints

- Each selected resource is occupied by the entire step. Oven sharing and automatic alternate-appliance selection are conservative: choose another resource explicitly and replan. Modes never create capacity.
- Dish chains are consecutive. Add explicit rest/hold/store steps for waiting; shared batches are entered as their own dish/steps and connected through dependencies, not inferred from dish names.
- Search is bounded to 25,000 nodes and a worker watchdog. A failure to find a supported schedule is not a proof that every possible cooking strategy is impossible.
- Actual progress is a completed prefix and at most one running step per dish. A replan can honestly report that fixed actual work misses the current meal target. Edit the remaining estimate/serving time or remove a pin, then preview again.
- State is local to a browser installation. File transfer is explicit; no simultaneous cross-device editing or backup service is implied.

## Manual acceptance still needed

These require a real device or the family's actual menu; they are not reported as tested:

- [ ] Install from Safari on the family's iPhone; verify standalone launch, offline readiness and reopening after device restart.
- [ ] Run a timer with the phone locked, app backgrounded and app closed. Confirm restored deadlines and the displayed alert limitations. Do not rely on closed/suspended browser alarms.
- [ ] Exercise screen wake lock/audio/notification permission behavior on the target phone.
- [ ] Enter a real gathering menu and assess setup effort, holding guidance, equipment turnaround and print usefulness with family members.

The implementation stages are complete; these practical acceptance checks remain open and visible rather than blocking the availability of a tested first release.

## Follow-up verification: activity blocks and start times

13 additional model tests cover daily/one-date/overnight activities, DST expansion/rejection, family handoffs, explicit hands-on attention, selected cook/appliance and whole-kitchen scopes, exact boundaries, earliest optimization, bounded-search qualification, independent verification, both-plan export validation and legacy exports. Two additional browser scenarios cover editing/deleting/presetting activity blocks, both displayed start times, reviewing/accepting the earlier complete plan and offline persistence. All 36 model tests and 15 Chromium scenarios pass.
