# Implementation contracts

The original draft is preserved in requirements.md. This document resolves its implementation choices for the first release.

## Data and persistence

All timestamps are integer UTC epoch milliseconds. UI dates are interpreted in the gathering's IANA time zone. Missing/repeated local clock-change times are rejected, not guessed. Duration inputs are integer minutes; actual progress retains millisecond timestamps. IDs are UUID strings, unique within a gathering. Text is rendered as text through HTML escaping, including imported text.

| Record | Fields |
|---|---|
| Gathering | id/name/zone: string; revision: nonnegative integer; planningStart/updatedAt: timestamp; gapMinutes: 0–240 integer; extraPerHour: 0–60 integer; occasions/resources/people/dishes: arrays; schedule: accepted schedule or null |
| ServingOccasion | id/name: string; servingAt: timestamp |
| Resource | id/name: string; gapMinutes: 0–240 integer or null (inherit); windows: availability array |
| Person | id/name: string; windows: availability array |
| Availability | start/end: timestamps; end strictly after start; empty list means available throughout the plan |
| DishInstance | id/name: string; servings: 1–10000 integer; occasionId: ID or null; servingAt: timestamp or null (inherit occasion); canHold: null/true/false; holdMinutes: 0–10080 integer; holdMethod: string; notes: string; steps: 1–40 consecutive steps |
| Step | id/name: string; kind: step kind; minutes: 1–10080 integer; resources: resource IDs simultaneously occupied; personId: ID or null; mode: free text; extraPerHour: 0–60 integer or null; dependsOn: extra predecessor step IDs; pinnedStart: timestamp or null; progress: actual progress or null |
| ActualProgress | start: timestamp; end: null (running) or timestamp ≥ start (complete) |
| AcceptedSchedule | status: ready; rows: schedule rows; nodes: search count; generatedAt: timestamp; stale: optional true after input/progress changes |
| ScheduleRow | stepId/dishId/dishName/stepName/kind; start/end timestamps; offset/length milliseconds; recipeMinutes/extraMinutes; resources/personId/mode; progress; dependsOn; pinned boolean |

Limits: 40 dishes, 40 steps/dish, 50 serving occasions, 30 appliances, 30 people, 100 availability windows/entity. Names/modes max 300 characters, holding method max 2000, notes max 5000. These bounds limit accidental pathological imports/searches. JSON import max 2 MiB, schemaVersion 1. Export contains app identifier, schemaVersion, exportedAt and one complete gathering. Future versions are rejected. Invalid input never replaces a local gathering.

canHold=null is an editable draft requiring a decision before scheduling. true requires a positive limit and nonempty method. false permits no final finish-to-serving gap. Extra preparation/storage/holding steps must explicitly model any occupied appliance.

Step kind values: prep, preheat, cook, release, rest, cool, hold, store, reheat, finish, cleanup. Only cook and reheat receive a proportional cooking allowance; others reserve their explicitly entered duration. Mode/temperature is descriptive; exclusive appliance reservations prevent incompatible modes from overlapping without attempting recipe conversion.

## Scheduling

Each dish is a contiguous chain. Additional dependencies connect steps across dishes. Explicit storage/hold/rest steps represent all intentional waiting. This avoids silently stretching a recipe's holding time. Fixed actual work may include real gaps already elapsed; those gaps do not reserve equipment unless represented by an explicit step.

Backward placement explores dish order and collision/deadline/availability boundaries, keeping all resources global across days. Person reservations have no appliance gap. Each pair of different items on one appliance requires its configured gap; steps in the same item require no extra gap. No gap is added before first or after last use. Explicit cleanup/preheat consumes its own time in addition to the discretionary gap.

Additional cooking allowance uses the original recipe duration on every replan and is rounded up once per cooking/reheating step. It never compounds. Holding limits never grow to accommodate a scheduling reserve.

Actual progress must be a completed prefix, optionally followed by one running step. A started dish is anchored at actual timestamps. Completed durations use actual elapsed time; running steps reserve at least the original padded duration or elapsed time plus one minute, whichever is greater. A replan can report conflict if the current estimate no longer meets serving/holding constraints. The cook can adjust the remaining duration estimate or serving target and preview again. Completed/started timestamps and pinned work cannot silently move.

Accepted plan edits become stale. Stale plans remain visible as a reference, but starting another step requires a fresh accepted plan. Completing a running step remains available. Proposals list changed start times and only replace the accepted plan on explicit acceptance. Export preserves progress even for a stale plan. Import discards obsolete reservations and discloses that replanning is required.

| Scheduler status | Trigger | UI behavior |
|---|---|---|
| empty | No dishes | Add-dish guidance; no accepted partial plan |
| invalid | Missing/malformed settings, references, holding guidance or cyclic dependencies | List fields/constraints to fix |
| conflict | No candidate under current supported chain/constraint model, or incompatible actual/pinned work | Explain examples of conflicts and editable alternatives; no partial schedule |
| search-limit | 25,000 node bound reached | State that search did not prove infeasibility |
| ready | Complete placement passes independent verifier | Preview, then accept |

A worker isolates the synchronous search from the UI. A 20-second watchdog and worker crash handler release the busy state with recovery guidance. The independent verifier checks coverage, timestamps, durations, input-authoritative equipment/person fields, windows, gaps, dependency order, pins, actual history and serving/holding limits.

## Public module methods

| Module / method | Semantics |
|---|---|
| model.validate(g, {scheduling}) | Synchronous; returns unique validation errors; drafts may have unanswered holding permission |
| model.newGathering/newDish/newStep/exampleGathering | Synchronous; creates editable records and unique IDs; example is a separate gathering |
| model.paddedMinutes(g, step), target(g, dish) | Synchronous, pure; effective padded duration and serving target |
| scheduler.schedule(g, {now,maxNodes}) | Synchronous, pure calculation; returns complete result or issues; never mutates input |
| scheduler.verifySchedule(g, rows) | Synchronous independent invariant check; empty error list means verified |
| time.parseLocal(value, zone) | Synchronous; returns timestamp, throws for invalid/ambiguous/nonexistent local time |
| storage.openDatabase/listGatherings | Async; opens IndexedDB v1 / returns saved gatherings by update time |
| storage.saveGathering(g, expectedRevision) | Async transactional compare-and-write; returns saved snapshot at revision + 1; rejects stale revision or save failure |
| storage.deleteGathering(id, revision) | Async compare-and-delete; stale revisions cannot delete newer work |
| transfer.exportDocument(g) | Synchronous versioned JSON snapshot; includes in-memory edits even after a save failure |
| transfer.parseImport(text) | Synchronous validation and preview data; rejects invalid schema/references; checks accepted schedule; drops stale reservations |
| transfer.importedCopy(g) | Synchronous clone with new gathering ID, revision zero, no schedule/progress/pins |
| timers.timerState(step, now) | Synchronous absolute recipe deadline/remaining/overdue calculation; excludes allowance |
| pwa.setupPWA() | Async registration/offline-readiness/update UI setup; graceful failure leaves online app usable |

## Events and lifecycle

| Event | Payload / trigger | Consumer / result |
|---|---|---|
| Worker request | {id,gathering,options}; preview requested | Scheduler worker computes result |
| Worker result | {id,result} or {id,error}; calculation finishes | App shows matching proposal/errors, releases busy state |
| Revision broadcast | {id,revision}; successful save/delete | Other tab marks matching state stale; reload/export choice |
| CACHE_STATUS | {type}; readiness requested, MessagePort reply | Service worker checks every expected cached asset, responds {ready,version} |
| ACTIVATE_UPDATE | {type}; user accepts update prompt | Waiting worker skips waiting; initiating app reloads after controller change |
| Visibility/focus/online/offline | Browser events | Timer deadlines recalculate, revisions/readiness refresh as relevant |

Saves occur after accepted edits/progress/plan acceptance, never only on shutdown. UI mutations are guarded while saving. IndexedDB transactions enforce revisions even if a revision broadcast is missed. A failed save retains the in-memory state, presents an unsaved warning and allows export. Stale tabs cannot mutate until reloaded; modal edits remain available to cancel/export at the document level.

Startup loads and validates local records, restores progress from timestamps and registers the offline shell. Runtime timer/sound flags are initially off; the user enables sound/notifications and optional wake lock per session. No account, network data submission, autostart service or backend process exists. Closing the page releases runtime resources; before-unload warns for unsaved state/editor changes. Explicit editor cancellation asks before discarding changes.

Asset cache names include the installation scope and a content hash. Install caches the full shell, including worker and modules. First activation claims clients; later updates wait for explicit activation. Old caches are deleted only within this app's scoped prefix. IndexedDB is independent of asset caches. Notification permission is requested only after an explicit alert toggle; lack of platform support keeps visible timers working. Closed/suspended browser alarm delivery is not guaranteed.

## Activity blocks and earliest-start alternatives

Additive schema-1 fields preserve existing local plans and exports: `Gathering.activities` defaults to an empty list, and `Step.handsOn` defaults to null/automatic. `handsOn` is null/true/false; assigning a person always reserves attention. Automatic attention covers prep, finish and cleanup. Other steps are unattended between handoffs unless overridden. Prep, preheat, cook, reheat, release, finish and cleanup handoffs cannot occur inside a family break. Passive hold/store/rest/cool steps may span it when unassigned.

Activity: id/name strings; repeat `daily` or `once`; date YYYY-MM-DD for once; startTime/endTime HH:mm; scope `hands-on`, `all` or `selected`; personIds/resourceIds lists. Daily blocks repeat on local calendar dates in the plan horizon. Earlier end times cross midnight; equal start/end is rejected. Daily recurrence is limited to a one-year horizon. DST missing/repeated block times are rejected with the activity/date identified. Cooks/appliances referenced by blocks cannot be deleted without removing those assignments. At most 100 activity definitions are allowed.

Activity intervals are half-open for work reservations: a preparation step can finish at the start of a break or begin at its end. For an unattended cooking step, the finish may coincide with the break's start and the next start may coincide with its end; handoffs inside the break are blocked. Selected/all scope forbids any reservation overlap for the affected entity, including unattended cooking. No appliance item-gap is added to an activity; it is unavailable time, not another recipe item.

`activities.expandActivities(g)` synchronously returns concrete `{...activity, instanceId, start, end}` rows in the gathering zone. `activityConflict(row, activity)` checks work and handoffs. Both the placement engine and verifier use the authoritative step attention. Activity instances appear in the checklist, appliance view and print output; filtering dishes never removes activity constraints.

`scheduler.planOptions(g, options)` returns the backward plan plus an `earliestPlan` complete alternative. The earlier search minimizes the first step's start, seeded with the verified backward plan. An independent static lower bound includes holding, planning horizon, activities and availability. Reaching it proves an earliest start under the supported model; otherwise bounded search continues and reports whether it completed. Search exhaustion keeps a verified complete option and sets `earliestComplete=false`. The UI explicitly labels that result as the earliest feasible start found. The earlier plan is previewed before acceptance, saved locally and validated on import with its own full row set. It is not treated as additional simultaneous cooking work.
