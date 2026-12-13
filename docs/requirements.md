# Family Kitchen Timer and Event Cooking Planner

Plan multiple dishes backward from their serving dates and times across one or more days, coordinating timers, adjustable scheduling allowances and limited kitchen equipment.

**Status:** In Draft — concept captured December 13, 2026; scheduling, offline persistence and timer delivery need validation. This is a proposal, not an implementation-ready specification.

## Problem and intended outcome

For a large gathering, individual cooking timers do not answer “When must we start each dish, and can everything fit in our kitchen?” Several dishes may need the same oven or multicooker, while some can be made ahead and others must finish just before serving.

The family enters multiple dishes, each with a target serving date and time, equipment and holding requirements. Dishes can share a serving target or belong to different meals on the same or different days. One combined schedule checks shared resources across the entire gathering and provides a practical “what to do next” view during cooking.

Required delivery: an installable PWA hosted on GitHub Pages, with state stored locally in the browser and JSON export/import. No account or backend is required.

## Core workflow

1. Create a gathering: name, event time zone and optional guest count. Add one or more serving occasions, each with a label, date and local time, such as Friday dinner and Saturday lunch.
2. Describe available equipment: for example one oven and one Instant Pot/slow cooker. A single device that supports multiple modes remains one physical resource; two separate appliances are separate resources.
3. Add multiple dish instances, quantities, preparation/cooking steps, dependencies and estimated durations. Assign each to a serving occasion or enter its own serving date/time. Reusing a dish for another meal creates a separate instance unless a shared batch is explicitly modeled.
4. For each dish, specify whether it can be kept before serving, for how long, where, and whether reheating or finishing is required.
5. Set adjustable overage: a gap between uses of the same appliance and additional minutes per hour of cooking. Generate one schedule backward from all serving targets and review appliance reservations, assignments and conflicts.
6. During cooking, start timers and mark steps started/completed. If something runs late, preview the revised plan and its impact before accepting it.
7. Print or share the plan and reuse the menu for another event.

## UI / Tray / Interaction

### Event setup

Show a list of serving occasions with their dates/times and dishes, plus an “Add dish” action that stays easy to reach. Allow several occasions on one day and across multiple days. Each dish displays its resolved serving date/time; changing an occasion updates linked dishes while preserving explicit dish overrides.

Show equipment quantities and availability windows, plus event-wide overage controls with a preview of their effect. Allow preparation on earlier days; display full day/date labels across midnight. The combined schedule must reveal conflicts between meals, not just within each meal.

### Dish editor

| Input | Purpose |
|---|---|
| Serving occasion or explicit serving date/time | Give each dish its own deadline; default to the selected occasion | 
| Dish name and quantity/servings | Identify what the family is preparing; do not assume doubling a recipe doubles its cooking time |
| Steps and durations | Separate active preparation, preheat, cook, pressure release, rest, cool, hold, reheat and final assembly |
| Equipment per step | Reserve a specific appliance or an eligible alternative |
| Temperature/mode | Detect incompatible oven temperatures and mutually exclusive appliance modes |
| Dependencies | Express ordering within a dish and between dishes |
| Can be kept before serving? | Explicit yes/no choice; unknown holding limits block automatic early completion |
| Maximum holding duration and method | Describe how early a dish may finish and whether it occupies equipment while waiting |
| Make-ahead and reheating | Model preparation on an earlier day and all later cooling/storage/reheating work |
| Assigned family member | Clarify responsibility; optionally prevent overlapping hands-on steps for that person |
| Overage overrides | Inherit event defaults or override extra cooking minutes per hour for a step; appliance gap overrides live in the equipment editor |

Keep holding information explicit: “Can wait 30 minutes, covered, off the oven” differs from “Keep warm in the oven for 30 minutes.” Holding limits are entered from the family's recipe or trusted guidance. The app must not infer that arbitrary storage or holding is safe.

### Schedule and cooking views

- A chronological checklist grouped by day and serving occasion, plus a timeline grouped by appliance. Filters narrow the view without removing hidden dishes from conflict checking.
- Each step shows dish, start/end time, equipment, person and status.
- Highlight the next actions and overdue work, with large controls suitable for a kitchen.
- Display conflicts in plain language, such as “Both dishes need the only oven at different temperatures.”
- Offer explicit alternatives: finish a holdable dish earlier, use another appliance, move suitable preparation to the previous day, or change serving time. Never silently change recipe temperatures or durations.
- Separate estimated ready times from actual progress. Timer completion prompts a check; it does not assert that food is done.
- Include print and portable export so the plan can be used without every family member opening the app.

## Architecture

### Folder layout

Proposed implementation layout in a future application repository:

```
family-kitchen-planner/
  src/
    model.js
    scheduler.js
    storage.js
    transfer.js
    timers.js
    app.js
  manifest.webmanifest
  sw.js
  icons/
  tests/
```

### Stack

Required platform: a static PWA on GitHub Pages. Proposed implementation: vanilla JavaScript and HTML/CSS, a web app manifest, a service worker for offline app assets, IndexedDB for local event documents/progress/settings, printable HTML and versioned JSON export/import. No server-side application, account, external database or automatic cross-device synchronization.

Exports contain the gathering, all serving occasions and dish instances, equipment, overage settings, accepted schedule and progress. Import validates schema and references, previews the contents, then explicitly replaces an existing gathering or creates a new copy; never silently merge timers or overwrite newer work. A copied gathering resets running progress by default. Display save failures and offer export of the current in-memory state.

No external libraries are selected at the concept stage. Reminder delivery and scheduling-library choices require separate feasibility work.

## Components

| Component | Responsibility | Proposed data |
|---|---|---|
| Event/menu model | Capture multiple serving deadlines independently of the generated schedule | Gathering, ServingOccasion, DishInstance, Step, Dependency, Resource, Person, HoldingRule, OveragePolicy |
| Scheduler | Place steps under time, dependency and equipment constraints; return a plan or explain conflicts | Reservations, planned start/end, buffers, unresolved conflicts |
| Storage | Save gatherings, reusable menus, settings and actual progress locally in IndexedDB | Versioned gathering document and schedule revision |
| Transfer | Validate and preview JSON import; export current state | Schema version, gathering snapshot and export timestamp |
| Offline shell | Cache application assets without storing user state in the asset cache | Manifest, service worker and cache version |
| Timers | Track running steps using absolute deadlines and restore remaining time when reopened | Actual start, due time, completion state |
| Interface | Event setup, dish editing, timeline, checklist and print | Current event and selected schedule revision |

Method signatures, event payloads, full field types and enum transitions remain open. Define them before declaring the specification complete.

### Scheduling behavior

- Work backward from each dish's resolved serving date/time, keeping dishes close to their own target unless their explicit holding rules permit earlier completion. Reserve resources globally across all days and serving occasions.
- Model a dish as dependent steps rather than one duration. Preheating, pressure release, appliance turnaround and reheating consume time and may reserve equipment.
- Default each physical appliance to exclusive use. Oven sharing requires explicit compatible temperature and capacity settings; do not treat one oven as unlimited space.
- Reserve holding equipment until the dish leaves it. “Finished cooking” does not automatically release an occupied slow cooker.
- Use a maximum finish-to-serving gap for holdable dishes, measured against that dish's target. A dish that cannot wait finishes at its serving time after any required rest.
- Distinguish hands-on effort from unattended cooking. Optional cook availability limits apply to hands-on steps.
- Preserve started/completed work and user-pinned reservations when replanning. Show proposed shifts to remaining work.
- Detect dependency cycles, missing durations, impossible deadlines and insufficient resources before presenting a plan as feasible.
- If a scheduling search stops without a plan, distinguish “no plan found within the search limit” from proven infeasibility. Never label a partial schedule as ready to use.

### Adjustable scheduling overage

Two independent controls add visible planning allowances. Initial proposed defaults use the user's examples: **20 minutes between appliance uses** and **10 extra minutes per hour of cooking**. Both accept zero and remain editable; these are planning preferences, not recipe recommendations.

1. **Cooking allowance:** for each cooking or reheating step, calculate additional minutes from its original recipe duration: `extraMinutes = ceil(baseMinutes × extraMinutesPerHour / 60)`. Planned duration is `baseMinutes + extraMinutes`. Thus 60 minutes becomes 70, 90 becomes 105, and 120 becomes 140 at a rate of 10. Compute from the original duration every time; replanning must not compound the allowance. Exclude preparation, preheating, pressure release, resting, cooling, holding and turnaround steps unless the user explicitly adds a separate duration.
2. **Appliance gap:** between consecutive item reservations on the same physical appliance, require the configured idle/changeover interval. Measure from the previous item's complete release, including holding/release/cleanup steps using that appliance, to the next item's first reservation. Do not add a gap between consecutive steps belonging to the same item, between different appliances, before the first use, or after the last use. An explicit cleanup/preheat step is actual work in addition to this discretionary gap; label both to avoid hidden double counting.
3. **Overrides:** event defaults apply unless an appliance overrides the gap or a cooking step overrides the rate. A zero override disables that allowance at that scope; clearing an override restores inheritance. Show effective values beside each reservation.
4. **Effect on the plan:** allowances reserve real schedule space and may make a menu infeasible. Show recipe time, added allowance and resulting reserved time separately. Do not expand permitted holding time to make buffers fit.
5. **Cooking mode:** recipe timers retain the original duration; the allowance is a separately labeled planning reserve. At the recipe deadline, prompt the cook to check progress. Reaching the padded deadline does not automatically mark food done. Early completion releases equipment only after any remaining release/holding/cleanup steps, and subsequent use still respects the configured gap. Revised schedules need explicit acceptance.
6. **Example:** a two-hour oven item reserves 140 minutes at 10 extra minutes/hour. With a 20-minute gap, the next oven item begins at least 20 minutes after the first fully releases the oven. A second dish needing 60 recipe minutes reserves 70 minutes. With no other steps, the two items need 230 minutes of oven schedule from first start to second finish. Both dishes must also meet their own serving and holding constraints.

A first prototype can use deterministic backward placement with bounded backtracking. Algorithm selection and performance limits remain unresolved until representative menus are tested.

## Settings

Settings are provisional, not a final implementation contract.

| Setting | Proposed default | User control |
|---|---|---|
| Serving occasions | One or more required, each with date/time and label | Gathering editor |
| Dish serving target | Selected occasion, or explicit date/time override | Dish editor |
| Event time zone | Device zone, explicitly confirmed/displayed | Event editor |
| Equipment | One exclusive oven; other devices added explicitly | Equipment editor |
| Step duration | Required for every timed step | Dish editor |
| Holding permission | Unspecified until answered; no automatic early completion | Dish editor |
| Holding limit/method | Required when holding is allowed | Dish editor |
| Notifications | Off until enabled | Cooking view |
| Gap between appliance items | Proposed 20 minutes; integer 0–240 inclusive | Gathering default and per-appliance override |
| Additional cooking minutes per hour | Proposed 10; integer 0–60 inclusive | Gathering default and per-cooking-step override |

The overage settings are integer minutes, exposed in the UI, persisted with the gathering and included in exports. Reject invalid input without replacing the last valid value. If saving fails, retain the edited state in memory, mark it unsaved and offer export. Any other unfinished types, ranges and setting contracts must be specified in the next design stage.

## Startup Sequence

1. Open the cached PWA shell when available and load saved gatherings, settings and schema version from IndexedDB.
2. Validate stored data and surface recovery/import options if loading fails.
3. Restore actual step progress and timer deadlines from timestamps.
4. Open the event dashboard, showing current plan validity and overdue actions.

Offline installation/cache readiness, migrations and multi-tab coordination require implementation design and device validation.

## Shutdown Sequence

1. Persist accepted plan changes and progress as they happen; do not rely on page close.
2. On leaving the cooking view, indicate any known reminder limitations.
3. On reopen, recompute timer display from saved deadlines and reconcile progress.

## Single-Instance Behaviour

Multiple tabs must not overwrite newer progress silently. Decide between a single editing tab and revision-based conflict handling during detailed design. Cross-device simultaneous editing is outside the proposed first release.

## Error Handling

| Condition | Expected behavior |
|---|---|
| Missing required dish input | Identify the exact fields; keep the draft editable |
| Resource conflict or impossible deadline | Explain affected steps and constraints; offer editable alternatives |
| Dependency cycle | Identify the cycle and block scheduling |
| Save failure | Keep the working state available and offer export; never claim it saved |
| Late task | Show likely impact and a proposed remaining schedule |
| App suspended or closed | Restore deadlines on return; do not promise background alarms without validation |
| Concurrent edit or stale import | Require explicit resolution; preserve the existing event |

## Edge Cases

- Empty menu: show an empty event and an “Add dish” action.
- Events spanning multiple days, midnight, daylight-saving changes or a device time-zone change: preserve the event's intended serving time and label dates clearly.
- Two dishes competing for the only multicooker: account for cooking, release, emptying, cleanup and holding.
- Roast resting while another dish bakes: release the oven only if resting occurs elsewhere.
- Make-ahead dish: include storage and reheating, rather than only shifting the original cooking step.
- Ingredient or equipment substitutions: require the cook to confirm changed durations and constraints.
- One cook assigned overlapping active tasks: flag conflict when person capacity is enabled.
- Changed serving occasion or dish override: regenerate unstarted work across affected meals while retaining actual history and explicit locks.
- Friday dinner and Saturday lunch reuse the same oven: check the full interval, including any overnight occupation.
- Reused dish name on different days: keep separate instance IDs, timers and serving targets.
- Zero overage, fractional-hour cooking, overrides and repeated replanning: apply the documented formula once and preserve recipe durations.
- Browser data cleared or another browser/device used: local plans are absent until explicitly imported from an export.
- Missing holding guidance: do not invent a duration or silently schedule the dish hours early.

## Deployment

Host the static PWA on GitHub Pages with paths, manifest scope and service-worker scope compatible with a repository subdirectory. Cache the complete application shell for offline use after a successful initial load; expose offline readiness rather than assuming the first page view finishes caching. Keep IndexedDB state separate from versioned asset caches, preserve it through app updates and defer activation of updates during an active cooking session until accepted.

All scheduling and saves run in the browser. Export/import is the transfer and backup mechanism; publishing to GitHub Pages never publishes saved household data. Include a visible export action and last successful save status. Detailed installation/update recovery behavior and real iPhone timer tests remain required before promising reliable background alarms.

## Key Risks

- Cooking durations are estimates; a feasible plan does not guarantee every dish finishes on time.
- Holding and storage constraints must come from appropriate recipe/guidance inputs; the planner is not a food-safety validator.
- Browser suspension may prevent reliable background alarms.
- Too much recipe entry could make the planner slower to use than paper.
- Shared planning via exported files is simpler than live collaboration but needs clear revision ownership.

## Decision Log

| Question | Current direction | Rationale |
|---|---|---|
| Primary purpose | Family event cooking planner with timers | Scheduling shared resources is the central need |
| Serving targets | Multiple dishes and serving occasions across one or more days | Different meals share the same limited kitchen resources |
| Delivery and state | GitHub Pages PWA, browser-local IndexedDB and JSON export/import | Required static deployment and local ownership |
| Overage | Editable appliance gap and extra cooking minutes per hour | Accounts for turnaround and uncertainty without changing recipe durations |
| Resource identity | Physical appliance, with modes | One Instant Pot cannot pressure-cook and slow-cook two dishes simultaneously |
| Holding | Explicit per-dish method and duration | Enables realistic early finishes and resource reuse |
| Initial sharing | Print/export; live editing deferred | Keeps the initial scope manageable |
| Project status | In Draft | Detailed contracts and practical validation remain open |

## MVP and validation

First release candidate: a gathering with multiple dish instances and serving occasions across one or more days, manually entered steps, exclusive appliance reservations, explicit holding constraints, adjustable overage, backward scheduling, conflict explanations, a cooking checklist, GitHub Pages PWA/offline shell, local IndexedDB saving and JSON import/export plus printing. Recipe scraping, automatic recipe conversion, shopping lists and live family synchronization are later possibilities.

Before implementation readiness:

1. Walk through a real family menu and measure entry effort.
2. Verify schedule invariants: dependency order, no resource overlap, holding limits and serving deadlines.
3. Check feasible and infeasible single-oven menus, a shared multicooker, a make-ahead/reheat menu, and multiple serving occasions on the same and different days.
   - Verify 60/90/120-minute cooking steps become 70/105/140 minutes at the example rate; the two-item example totals 230 minutes.
   - Check zero and inherited/explicit overrides, exact gap boundaries, no gaps within an item or across appliances, and no compounding after replanning.
   - Confirm allowances can produce a visible conflict without changing a dish's holding limit or recipe timer.
4. Validate lateness handling and preservation of completed/started work.
5. Test multi-day/time-zone behavior, IndexedDB save recovery, JSON export/import round trips, stale/invalid imports and printing. Verify offline startup and asset updates retain saved gatherings under the GitHub Pages repository path.
6. Validate timers with the phone locked, app backgrounded, app closed and device offline.
7. Specify remaining data types, public methods, events, settings and lifecycle behavior; rerun the repository readiness checklist.

**Readiness evaluation:** Concept coverage is captured, including lifecycle and edge-case sections from the template. The implementation checklist does not pass yet: APIs/events, complete settings contracts, concurrency, offline/update recovery and timer guarantees are unresolved. Keep this idea in draft.
