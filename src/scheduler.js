import { validate, paddedMinutes, target } from './model.js';
import { MINUTE, formatTime } from './time.js';
import { expandActivities, activityConflict, needsAttention } from './activities.js';

// Dish steps form a contiguous chain. Waiting/storage/holding must be explicit
// steps, which prevents hidden gaps from bypassing a dish's holding limits.
function layout(g, dish, now) {
  const rows = [];
  let offset = 0, anchor = null;
  for (const s of dish.steps) {
    if (s.progress && anchor !== null) offset = s.progress.start - anchor;
    if (!s.progress && rows.at(-1)?.progress) {
      const preceding = rows.at(-1);
      if (preceding.progress.end !== null && anchor !== null) offset = Math.max(offset, now - anchor);
    }
    const minutes = s.progress?.end != null
      ? (s.progress.end - s.progress.start) / MINUTE
      : s.progress ? Math.max(paddedMinutes(g, s), Math.ceil((now - s.progress.start) / MINUTE) + 1) : paddedMinutes(g, s);
    const lock = s.progress?.start ?? s.pinnedStart;
    if (lock !== null) {
      const implied = lock - offset;
      if (anchor !== null && anchor !== implied) return { error: `${dish.name}: pinned work conflicts with actual progress or another pin. Unpin remaining work to replan.` };
      anchor = implied;
    }
    rows.push({ stepId: s.id, dishId: dish.id, dishName: dish.name, stepName: s.name, kind: s.kind,
      offset, length: minutes * MINUTE, recipeMinutes: s.minutes,
      extraMinutes: Math.max(0, paddedMinutes(g, s) - s.minutes), resources: s.resources,
      personId: s.personId, handsOn: needsAttention(s), mode: s.mode, progress: s.progress, dependsOn: s.dependsOn,
      pinned: s.pinnedStart !== null });
    offset += minutes * MINUTE;
  }
  const latest = target(g, dish) - offset;
  const earliest = Math.max(g.planningStart, target(g, dish) - (dish.canHold ? dish.holdMinutes * MINUTE : 0) - offset);
  return { dish, rows, length: offset, earliest, latest, anchor };
}
function gap(g, a, b, resourceId) {
  if (a.dishId === b.dishId) return 0;
  return (g.resources.find(r => r.id === resourceId)?.gapMinutes ?? g.gapMinutes) * MINUTE;
}
function occupiedTogether(g, a, b) {
  for (const id of a.resources.filter(id => b.resources.includes(id))) {
    const clearance = gap(g, a, b, id);
    if (a.start < b.end + clearance && b.start < a.end + clearance) return { name: g.resources.find(r => r.id === id)?.name, clearance };
  }
  if (a.personId && a.personId === b.personId && a.start < b.end && b.start < a.end) return { name: g.people.find(p => p.id === a.personId)?.name, clearance: 0 };
  return null;
}
function withinWindows(entity, row) {
  return !entity.windows.length || entity.windows.some(w => row.start >= w.start && row.end <= w.end);
}
function materialize(block, start) { return block.rows.map(r => ({ ...r, start: start + r.offset, end: start + r.offset + r.length })); }
function checkRows(g, rows, placed, activities) {
  const combined = [...placed, ...rows], byId = new Map(combined.map(r => [r.stepId, r]));
  for (const row of rows) {
    for (const activity of activities) if (activityConflict(row, activity)) return `${activity.name}: ${row.dishName} / ${row.stepName} conflicts with blocked time (${formatTime(activity.start, g.zone)}–${formatTime(activity.end, g.zone)}).`;
    for (const entity of [...g.resources.filter(r => row.resources.includes(r.id)), ...g.people.filter(p => p.id === row.personId)]) {
      if (!withinWindows(entity, row)) return `${entity.name} is unavailable for ${row.dishName} / ${row.stepName}.`;
    }
    for (const other of placed) {
      const overlap = occupiedTogether(g, row, other);
      if (overlap) return `${overlap.name}: ${row.dishName} / ${row.stepName} conflicts with ${other.dishName} / ${other.stepName}${overlap.clearance ? ' including the appliance gap' : ''}.`;
    }
  }
  for (const row of combined) {
    for (const id of row.dependsOn) {
      const before = byId.get(id);
      if (before && before.end > row.start) return `${row.dishName} / ${row.stepName} starts before its dependency finishes.`;
    }
  }
  return null;
}
function candidates(g, block, placed, activities, earliest = false) {
  if (block.anchor !== null) return [block.anchor];
  const values = new Set([block.latest, block.earliest]);
  // Collision boundaries and window boundaries are sufficient candidates for
  // packing contiguous chains; bounded backtracking explores dish order too.
  for (const r of block.rows) {
    for (const activity of activities) {
      for (const boundary of [activity.start, activity.end]) { values.add(boundary - r.offset); values.add(boundary - r.offset - r.length); }
    }
    for (const old of placed) {
      for (const id of r.resources.filter(id => old.resources.includes(id))) {
        const clearance = gap(g, r, old, id);
        values.add(old.start - clearance - r.offset - r.length);
        values.add(old.end + clearance - r.offset);
      }
      if (r.personId && r.personId === old.personId) {
        values.add(old.start - r.offset - r.length); values.add(old.end - r.offset);
      }
      if (r.dependsOn.includes(old.stepId)) values.add(old.end - r.offset);
      if (old.dependsOn.includes(r.stepId)) values.add(old.start - r.offset - r.length);
    }
    for (const entity of [...g.resources.filter(x => r.resources.includes(x.id)), ...g.people.filter(p => p.id === r.personId)]) {
      for (const w of entity.windows) { values.add(w.end - r.offset - r.length); values.add(w.start - r.offset); }
    }
  }
  return [...values].filter(t => t >= block.earliest && t <= block.latest).sort((a, b) => earliest ? a - b : b - a);
}
export function schedule(g, { now = Date.now(), maxNodes = 25000, preference = 'latest', seedRows = null } = {}) {
  const errors = validate(g, { scheduling: true });
  if (errors.length) return { status: 'invalid', issues: errors, rows: [], nodes: 0 };
  if (!g.dishes.length) return { status: 'empty', issues: ['Add a dish to build your cooking plan.'], rows: [], nodes: 0 };
  const activities = expandActivities(g);
  const early = preference === 'earliest';
  const blocks = g.dishes.map(d => layout(g, d, now));
  if (blocks.some(b => b.error)) return { status: 'conflict', issues: blocks.filter(b => b.error).map(b => b.error), rows: [], nodes: 0 };
  const issues = new Set();
  let nodes = 0, exhausted = false;
  const initiallyFixed = blocks.filter(b => b.anchor !== null);
  let fixedRows = [];
  for (const b of initiallyFixed) {
    if (b.anchor < b.earliest || b.anchor > b.latest) issues.add(`${b.dish.name}: actual or pinned work cannot meet the serving/holding window. Change the target, recipe estimate or pins.`);
    const rows = materialize(b, b.anchor), conflict = checkRows(g, rows, fixedRows, activities);
    if (conflict) issues.add(conflict);
    fixedRows.push(...rows);
  }
  if (issues.size) return { status: 'conflict', issues: [...issues], rows: [], nodes };
  let best = early && seedRows && !verifySchedule(g, seedRows).length ? seedRows : null;
  let bestStart = best ? Math.min(...best.map(r => r.start)) : Infinity;
  // A bound from each dish in isolation includes availability and activities.
  // Reaching this bound proves that no earlier complete plan is possible.
  const staticEarliest = new Map(blocks.map(b => {
    const times = candidates(g, b, [], activities, true).filter(t => t >= b.earliest && t <= b.latest && !checkRows(g, materialize(b, t), [], activities));
    return [b.dish.id, times[0] ?? Infinity];
  }));
  const lowerBound = Math.min(...staticEarliest.values());
  let optimal = bestStart === lowerBound;
  function search(remaining, placed) {
    if (!remaining.length) {
      if (!early) return placed;
      const first = Math.min(...placed.map(r => r.start));
      if (first < bestStart) { bestStart = first; best = placed; }
      if (bestStart === lowerBound) optimal = true;
      return optimal ? best : null;
    }
    if (nodes >= maxNodes) { exhausted = true; return null; }
    if (early && Math.min(...placed.map(r => r.start), ...remaining.map(b => staticEarliest.get(b.dish.id))) >= bestStart) return null;
    const choices = remaining.map(b => ({ b, times: candidates(g, b, placed, activities, early) })).sort((a, b) => early ? (a.times[0] ?? Infinity) - (b.times[0] ?? Infinity) : a.times.length - b.times.length || a.b.latest - b.b.latest);
    for (const { b, times } of choices) {
      if (!times.length) issues.add(`${b.dish.name}: no room between the earliest planning time and its serving/holding limits.`);
      for (const start of times) {
        if (++nodes > maxNodes) { exhausted = true; return null; }
        const rows = materialize(b, start), conflict = checkRows(g, rows, placed, activities);
        if (conflict) { if (issues.size < 8) issues.add(conflict); continue; }
        const result = search(remaining.filter(x => x !== b), [...placed, ...rows]);
        if (result) return result;
        if (exhausted) return null;
      }
    }
    return null;
  }
  const found = early && optimal ? best : search(blocks.filter(b => b.anchor === null), fixedRows);
  const result = found ?? best;
  if (early && result && !exhausted) optimal = true;

  if (!result) return { status: exhausted ? 'search-limit' : 'conflict', issues: [exhausted ? 'No plan found within the search limit. This does not prove the menu is impossible.' : 'No plan found under the current timing, holding and equipment constraints.', ...issues, 'Try an earlier planning start, a different appliance, a recipe-approved holding window, smaller overage or another serving time.'], rows: [], nodes };
  const rows = result.sort((a, b) => a.start - b.start || a.stepId.localeCompare(b.stepId));
  const invalid = verifySchedule(g, rows);
  if (invalid.length) return { status: 'invalid', issues: invalid, rows: [], nodes };
  return { status: 'ready', issues: [], rows, nodes, generatedAt: now, ...(early ? { earliestComplete: optimal, searchLimited: exhausted } : {}) };
}
// Re-evaluate output independently of placement, including exact row coverage,
// durations, deadlines, dependencies, occupancy, windows and immutable work.
export function verifySchedule(g, rows) {
  if (!Array.isArray(rows) || rows.some(r => !r || !Number.isSafeInteger(r.start) || !Number.isSafeInteger(r.end) || r.end < r.start || !Array.isArray(r.resources) || !Array.isArray(r.dependsOn))) return ['Invalid schedule rows or timestamps.'];
  let activities; try { activities = expandActivities(g); } catch (e) { return [e.message]; }
  const errors = [], lookup = new Map(rows.map(r => [r.stepId, r]));
  const steps = g.dishes.flatMap(d => d.steps);
  if (rows.length !== steps.length || lookup.size !== rows.length || rows.some(r => !steps.some(s => s.id === r.stepId))) errors.push('Schedule has missing, duplicate or unknown steps.');
  for (const d of g.dishes) {
    for (const [i, s] of d.steps.entries()) {
      const r = lookup.get(s.id); if (!r) continue;
      if (r.dishId !== d.id || r.start < g.planningStart || r.end < r.start) errors.push(`Invalid bounds: ${d.name} / ${s.name}.`);
      if (s.progress?.start != null && r.start !== s.progress.start) errors.push('Actual work was moved.');
      if (s.progress?.end != null && r.end !== s.progress.end) errors.push('Completed work was changed.');
      if (s.pinnedStart !== null && !s.progress && r.start !== s.pinnedStart) errors.push('Pinned work was moved.');
      if (!s.progress && r.end - r.start !== paddedMinutes(g, s) * MINUTE) errors.push('Wrong padded duration.');
      const previous = lookup.get(d.steps[i - 1]?.id);
      if (previous && previous.end > r.start) errors.push(`Dependency overlap: ${s.name}.`);
      if (previous && !previous.progress && !s.progress && previous.end !== r.start) errors.push('Implicit holding gap found. Use an explicit holding/storage step.');
      for (const id of s.dependsOn) if (lookup.get(id)?.end > r.start) errors.push(`Dependency is late: ${s.name}.`);
      // Use authoritative input resource/person fields, not output annotations.
      const inputRow = { ...r, resources: s.resources, personId: s.personId, handsOn: needsAttention(s), kind: s.kind };
      for (const activity of activities) if (activityConflict(inputRow, activity)) errors.push(`${activity.name}: step overlaps blocked time.`);
      for (const entity of [...g.resources.filter(x => s.resources.includes(x.id)), ...g.people.filter(p => p.id === s.personId)]) if (!withinWindows(entity, inputRow)) errors.push(`${entity.name} availability violated.`);
    }
    const last = lookup.get(d.steps.at(-1)?.id);
    if (last && (last.end > target(g, d) || last.end < target(g, d) - (d.canHold ? d.holdMinutes * MINUTE : 0))) errors.push(`${d.name} misses its serving/holding window (${formatTime(target(g, d), g.zone)}).`);
  }
  const authoritative = rows.map(r => { const s = steps.find(s => s.id === r.stepId); return s ? { ...r, resources: s.resources, personId: s.personId } : r; });
  for (let i = 0; i < authoritative.length; i++) for (let j = i + 1; j < authoritative.length; j++) {
    const conflict = occupiedTogether(g, authoritative[i], authoritative[j]);
    if (conflict) errors.push(`${conflict.name}: overlapping reservations or missing gap.`);
  }
  return [...new Set(errors)];
}

// Both alternatives are complete, independently verified schedules. Optimization
// returns its best verified result if the search budget is exhausted.
export function planOptions(g, options = {}) {
  const plan = schedule(g, options);
  if (plan.status !== 'ready') return plan;
  const earlier = schedule(g, { ...options, preference: 'earliest', seedRows: plan.rows });
  if (earlier.status === 'ready') plan.earliestPlan = earlier;
  return plan;
}
