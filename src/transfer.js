import { SCHEMA, validate, clone, uid, paddedMinutes } from './model.js';
import { verifySchedule } from './scheduler.js';
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export function exportDocument(g) {
  return JSON.stringify({ app: 'family-kitchen-timer', schemaVersion: SCHEMA, exportedAt: new Date().toISOString(), gathering: g }, null, 2);
}
export function parseImport(text) {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) throw Error('Import is limited to 2 MB.');
  let doc; try { doc = JSON.parse(text); } catch { throw Error('This file is not valid JSON.'); }
  if (doc?.app !== 'family-kitchen-timer' || doc.schemaVersion !== SCHEMA) throw Error('Unsupported export format or schema version.');
  const errors = validate(doc.gathering);
  if (errors.length) throw Error(errors.join('\n'));
  const g = clone(doc.gathering);
  const scheduleWasStale = g.schedule?.stale === true;
  if (scheduleWasStale) g.schedule = null;
  if (g.schedule) {
    if (g.schedule.status !== 'ready' || !Array.isArray(g.schedule.rows)) throw Error('Invalid saved schedule.');
    const errors = [...validate(g, { scheduling: true }), ...verifySchedule(g, g.schedule.rows)];
    if (errors.length) throw Error(`Saved schedule is invalid: ${errors.join(' ')}`);
    const plans = [g.schedule];
    if (g.schedule.earliestPlan) {
      const earlier = g.schedule.earliestPlan;
      if (earlier.status !== 'ready' || !Array.isArray(earlier.rows) || typeof earlier.earliestComplete !== 'boolean' || verifySchedule(g, earlier.rows).length) throw Error('Invalid earlier-start alternative.');
      delete earlier.earliestPlan; plans.push(earlier);
    }
    // Rebuild visible labels/annotations from validated input, never imported HTML.
    for (const r of plans.flatMap(plan => plan.rows)) {
      const d = g.dishes.find(d => d.steps.some(s => s.id === r.stepId)), s = d.steps.find(s => s.id === r.stepId);
      Object.assign(r, { dishId: d.id, dishName: d.name, stepName: s.name, resources: s.resources, personId: s.personId, mode: s.mode, kind: s.kind, recipeMinutes: s.minutes, extraMinutes: paddedMinutes(g, s) - s.minutes, progress: s.progress, pinned: s.pinnedStart !== null, dependsOn: s.dependsOn });
    }
  }
  return { gathering: g, exportedAt: doc.exportedAt, scheduleWasStale };
}
export function importedCopy(g) {
  const copy = clone(g); copy.id = uid(); copy.name += ' (copy)'; copy.revision = 0; copy.schedule = null;
  for (const d of copy.dishes) for (const s of d.steps) { s.progress = null; s.pinnedStart = null; }
  return copy;
}
