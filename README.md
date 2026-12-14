# Gather · Family Kitchen Planner

Plan multiple dishes for meals on one or more days, working backward from serving time while sharing a limited kitchen. A small, offline PWA with browser-local storage and no account.

**App:** [jschell.github.io/kitchen-timer](https://jschell.github.io/kitchen-timer/)

## Use it

1. Create a gathering or try the separate example gathering.
2. Set serving occasions, dates, time zone and earliest planning start. Dishes can override an occasion's serving time.
3. List physical appliances and optional cooks. Add availability windows if they are not available throughout the plan.
4. Add dishes and consecutive steps. Specify whether each dish can wait before serving and enter its holding limit/method when applicable.
5. Add meals or other blocked activities, once or every day. Choose family time (unattended cooking can continue), all kitchen work, or selected cooks/appliances.
6. Build the cooking plan, review the proposal and accept it. Switch between a chronological checklist and appliance reservations.
7. Start recipe timers and mark steps done while cooking. Preview/accept a replan after progress changes. Actual and pinned work stays fixed.
8. Export a JSON backup or print the complete cooking checklist. Import can create a fresh copy or explicitly replace a matching local gathering.

### Scheduling allowances

The editable gathering defaults are 20 minutes between different items on the same appliance and 10 extra planning minutes per cooking hour. Appliances can override the gap; cooking/reheating steps can override the rate. Blank inherits; zero disables.

`reserved cooking minutes = recipe minutes + ceil(recipe minutes × extra minutes per hour / 60)`

A 120-minute recipe reserves 140 minutes at the default rate. A subsequent 60-minute item reserves 70 minutes, with one 20-minute gap between the items: 230 minutes total. Recipe timers still ring at the recipe duration, independently of the reserve. Other step types receive no automatic allowance.

### Meals, breaks and start times

Use **Meals & breaks** near the top to add standard daily meal blocks or your own activities. Daily blocks use the gathering's time zone and repeat across its planning days, including overnight blocks. One-date blocks apply only on the selected day. Family breaks prevent preparation and cooking handoffs during the break; unattended cooking that started before it can continue. Choose an all-kitchen or selected-appliance block when even unattended use must stop. Step attention can be automatic, hands-on throughout, or unattended between handoffs; assigning a cook always reserves that person's attention.

The preview and accepted plan show **First task in this plan** and **Earliest feasible start**. The second time comes from a complete earlier schedule that also meets holding limits, blocked time, availability and shared resources; it is not just a subtraction from serving time. Review the earlier option's full checklist before accepting it. If bounded optimization stops early, the label says **Earliest feasible start found** rather than claiming a proven minimum. **Planning allowed from** is your editable lower bound, separate from both calculated start times. A stale plan clearly needs replanning.

### Holding and make-ahead meals

Steps in a dish are consecutive. Represent waiting explicitly with rest, cooling, storage or hold steps. Select the equipment occupied by each step: resting off the oven releases it, while a hold in a slow cooker continues to reserve that device. The dish's final finish-to-serving gap cannot exceed its entered holding limit. Holding limits come from your recipe/guidance; the app does not invent them.

Each appliance is exclusive. Two modes on one multicooker do not create two devices. Select several appliances only if that step occupies them all. Add separate entries for multiple ovens. Assign a cook only to steps needing that person's attention.

### Local storage and offline use

Plans, progress and settings are saved in IndexedDB in this browser. A visible save indicator reports failures. Export a backup before clearing site data or changing devices; no server copy exists. Multiple tabs use revision checks to prevent silent overwrites.

After the status says **Ready offline**, the app, scheduler and existing plans can be used without a connection. On iPhone, use Safari's **Share → Add to Home Screen**. The app offers updates explicitly; postpone an update while cooking. Installing is optional.

Keep the app open and active for timer alerts. Screen wake lock is optional where supported. Suspended/closed browser apps cannot be relied on for alarms; reopened timers recalculate from absolute deadlines. A timer prompts a recipe check, never automatic doneness.

## Development

Runtime: vanilla JavaScript modules, no external runtime dependencies, no build step. Node 24 is used for development tests.

```sh
npm ci
npm run serve
npm test
npx playwright install chromium
npm run test:browser
```

The browser tests serve this checkout from its parent directory under `/kitchen-timer/` to exercise Pages subpath behavior; name the checkout `kitchen-timer`. For an existing Chromium binary, set `CHROMIUM_PATH=/path/to/chromium`.

After editing any app asset, run `npm run version`. `npm run check` verifies JavaScript syntax, manifest paths and the content-based service worker version. CI runs the model and browser suites before deployment.

## GitHub Pages

The repository uses **GitHub Actions** as its Pages source. `.github/workflows/pages.yml` tests pull requests, then deploys only successful `main` builds using the official Pages artifact/deploy actions. The artifact includes only app files, icons and the manifest; no development dependencies, tests or local household data.

## Project documents

- [Implementation plan and remaining validation](docs/PLAN.md)
- [Data/API and scheduling contracts](docs/contracts.md)
- [Verification record](docs/VERIFICATION.md)
- [Original idea and requirements](docs/requirements.md)

The scheduler uses bounded backtracking over contiguous dish chains. Search failure is reported without claiming a mathematically impossible meal. Shared oven capacity and automatic appliance substitution are deliberately conservative: change an appliance assignment explicitly and preview again. Live collaboration, recipe scraping and automatic recipe conversion are outside this release.

MIT licensed.
