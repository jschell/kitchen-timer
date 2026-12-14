import { MINUTE, localInput, parseLocal, validZone } from './time.js';
import { validateActivities, expandActivities } from './activities.js';
export const SCHEMA = 1;
export const KINDS = ['prep', 'preheat', 'cook', 'release', 'rest', 'cool', 'hold', 'store', 'reheat', 'finish', 'cleanup'];
export const uid = () => globalThis.crypto.randomUUID();
export const clone = x => structuredClone(x);
export function newGathering() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const tomorrow = new Date(Date.now() + 86400000); tomorrow.setHours(18, 0, 0, 0);
  const servingAt = parseLocal(localInput(+tomorrow, zone), zone);
  return { id: uid(), name: 'Family gathering', zone, revision: 0,
    planningStart: servingAt - 2 * 86400000, gapMinutes: 20, extraPerHour: 10,
    occasions: [{ id: uid(), name: 'Dinner', servingAt }],
    resources: [{ id: uid(), name: 'Oven', gapMinutes: null, windows: [] }],
    people: [], activities: [], dishes: [], schedule: null, updatedAt: Date.now() };
}
export function newStep() {
  return { id: uid(), name: 'Cook', kind: 'cook', minutes: 60, resources: [], personId: null,
    mode: '', handsOn: null, extraPerHour: null, dependsOn: [], pinnedStart: null, progress: null };
}
export function newDish(g) {
  const step = newStep(); step.resources = g.resources[0] ? [g.resources[0].id] : [];
  return { id: uid(), name: '', servings: 1, occasionId: g.occasions[0]?.id ?? null,
    servingAt: null, canHold: null, holdMinutes: 0, holdMethod: '', notes: '', steps: [step] };
}
export function target(g, dish) {
  return dish.servingAt ?? g.occasions.find(o => o.id === dish.occasionId)?.servingAt;
}
export function paddedMinutes(g, step) {
  return step.minutes + (['cook', 'reheat'].includes(step.kind) ? Math.ceil(step.minutes * (step.extraPerHour ?? g.extraPerHour) / 60) : 0);
}
const integer = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
const stamp = x => Number.isSafeInteger(x) && x >= 0 && x <= 4102444800000;
const text = (x, max = 300) => typeof x === 'string' && x.length <= max;
export function validate(g, { scheduling = false } = {}) {
  const errors = [];
  const add = (ok, message) => { if (!ok) errors.push(message); };
  if (!g || typeof g !== 'object') return ['Invalid gathering document.'];
  add(text(g.id) && g.id.length > 0 && text(g.name) && !!g.name.trim(), 'Gathering needs a name and ID.');
  add(text(g.zone) && validZone(g.zone), 'Invalid event time zone.');
  add(stamp(g.planningStart), 'Set a valid earliest planning date/time.');
  add(integer(g.gapMinutes, 0, 240), 'Appliance gap must be 0–240 whole minutes.');
  add(integer(g.extraPerHour, 0, 60), 'Extra cooking time must be 0–60 whole minutes per hour.');
  add(integer(g.revision, 0, Number.MAX_SAFE_INTEGER), 'Invalid revision.');
  for (const key of ['occasions', 'resources', 'people', 'dishes']) {
    if (!Array.isArray(g[key])) return [...errors, `Missing ${key} list.`];
  }
  add(g.occasions.length <= 50 && g.resources.length <= 30 && g.people.length <= 30 && g.dishes.length <= 40, 'Limit: 50 occasions, 30 appliances, 30 people, 40 dishes.');
  if (g.dishes.some(d => !d || !Array.isArray(d.steps)) || [...g.occasions, ...g.resources, ...g.people].some(x => !x || typeof x !== 'object')) return [...errors, 'Malformed records or step lists.'];
  const activityErrors = validateActivities(g); errors.push(...activityErrors);
  const allIds = new Set();
  for (const x of [...g.occasions, ...g.resources, ...g.people, ...(Array.isArray(g.activities) ? g.activities : []), ...g.dishes, ...g.dishes.flatMap(d => Array.isArray(d?.steps) ? d.steps : [])]) {
    if (!x || typeof x !== 'object') return [...errors, 'Invalid record.'];
    add(text(x.id) && !!x.id && !allIds.has(x.id), 'Record IDs must be nonempty and unique.'); allIds.add(x.id);
    add(text(x.name) && !!x.name.trim(), 'Every occasion, appliance, person, dish and step needs a name.');
  }
  for (const o of g.occasions) add(stamp(o.servingAt) && o.servingAt >= g.planningStart, `Invalid serving date or before planning start: ${o.name}.`);
  for (const r of [...g.resources, ...g.people]) {
    if (g.resources.includes(r)) add(r.gapMinutes === null || integer(r.gapMinutes, 0, 240), `Invalid gap for ${r.name}.`);
    add(Array.isArray(r.windows) && r.windows.length <= 100, `Invalid availability for ${r.name}.`);
    if (!Array.isArray(r.windows)) continue;
    for (const w of r.windows) add(w && stamp(w.start) && stamp(w.end) && w.end > w.start, `Invalid availability window for ${r.name}.`);
  }
  const stepIds = new Set(g.dishes.flatMap(d => (d.steps ?? []).map(s => s.id)));
  const graph = new Map();
  for (const d of g.dishes) {
    add(integer(d.servings, 1, 10000), `Invalid servings for ${d.name}.`);
    add(d.servingAt === null || stamp(d.servingAt), `Invalid serving override for ${d.name}.`);
    add(d.occasionId === null || g.occasions.some(o => o.id === d.occasionId), `Missing serving occasion for ${d.name}.`);
    add(stamp(target(g, d)) && target(g, d) >= g.planningStart, `Set a serving date/time for ${d.name}.`);
    add([null, true, false].includes(d.canHold) && integer(d.holdMinutes, 0, 10080) && text(d.holdMethod, 2000) && text(d.notes, 5000), `Invalid holding rule or notes for ${d.name}.`);
    if (scheduling) {
      add(d.canHold !== null, `Choose whether ${d.name} can wait before serving.`);
      add(d.canHold !== true || (d.holdMinutes > 0 && !!d.holdMethod.trim()), `Enter a holding limit and method for ${d.name}.`);
    }
    if (!Array.isArray(d.steps) || !d.steps.length || d.steps.length > 40) { errors.push(`Add 1–40 steps for ${d.name}.`); continue; }
    let prefixEnded = false;
    for (const [i, s] of d.steps.entries()) {
      add(KINDS.includes(s.kind) && integer(s.minutes, 1, 10080), `Invalid step type/duration: ${d.name} / ${s.name}.`);
      add([undefined, null, true, false].includes(s.handsOn), `Invalid attention setting: ${s.name}.`);
      add(text(s.mode) && (s.extraPerHour === null || integer(s.extraPerHour, 0, 60)), `Invalid mode or overage: ${s.name}.`);
      add(Array.isArray(s.resources) && s.resources.length <= 30 && new Set(s.resources).size === s.resources.length && s.resources.every(id => g.resources.some(r => r.id === id)), `Missing or duplicate appliance: ${s.name}.`);
      add(s.personId === null || g.people.some(p => p.id === s.personId), `Missing cook: ${s.name}.`);
      add(Array.isArray(s.dependsOn) && s.dependsOn.every(id => stepIds.has(id) && id !== s.id), `Invalid dependency: ${s.name}.`);
      graph.set(s.id, [...(Array.isArray(s.dependsOn) ? s.dependsOn : []), ...(i ? [d.steps[i - 1].id] : [])]);
      add(s.pinnedStart === null || stamp(s.pinnedStart), `Invalid pinned start: ${s.name}.`);
      if (s.progress) {
        add(!prefixEnded && stamp(s.progress.start) && (s.progress.end === null || (stamp(s.progress.end) && s.progress.end >= s.progress.start)), `Invalid or out-of-order progress: ${s.name}.`);
        if (s.progress.end === null) prefixEnded = true;
        if (i && d.steps[i - 1].progress?.end != null) add(s.progress.start >= d.steps[i - 1].progress.end, `Actual steps overlap: ${s.name}.`);
      } else prefixEnded = true;
    }
  }
  const visiting = new Set(), done = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (done.has(id)) return true;
    visiting.add(id);
    for (const p of graph.get(id) ?? []) if (!visit(p)) return false;
    visiting.delete(id); done.add(id); return true;
  }
  add([...graph.keys()].every(visit), 'Dependencies contain a cycle.');
  if (scheduling && !errors.length) { try { expandActivities(g); } catch (e) { errors.push(e.message); } }
  return [...new Set(errors)];
}
export function exampleGathering() {
  const g = newGathering(); g.name = 'A weekend around the table';
  const dinner = g.occasions[0]; dinner.name = 'Saturday dinner';
  const saturday = new Date(localInput(dinner.servingAt, g.zone) + 'Z');
  saturday.setUTCDate(saturday.getUTCDate() + (6 - saturday.getUTCDay() + 7) % 7);
  dinner.servingAt = parseLocal(saturday.toISOString().slice(0, 16), g.zone);
  g.planningStart = dinner.servingAt - 2 * 86400000;
  const sunday = new Date(+saturday + 18 * 3600000);
  g.occasions.push({ id: uid(), name: 'Sunday lunch', servingAt: parseLocal(sunday.toISOString().slice(0, 16), g.zone) });
  g.resources.push({ id: uid(), name: 'Instant Pot / slow cooker', gapMinutes: null, windows: [] });
  g.people.push({ id: uid(), name: 'Cook 1', windows: [] });
  const make = (name, minutes, hold, resource, occasion = dinner) => {
    const d = newDish(g); Object.assign(d, { name, occasionId: occasion.id, canHold: hold > 0, holdMinutes: hold, holdMethod: hold ? 'Example: replace with your recipe’s holding method and limit' : '' });
    Object.assign(d.steps[0], { name: 'Cook', minutes, resources: [resource.id], mode: resource === g.resources[0] ? '375°F' : 'Pressure cook' });
    g.dishes.push(d); return d;
  };
  make('Roasted vegetables', 60, 240, g.resources[0]);
  make('Baked pasta', 90, 30, g.resources[0]);
  const stew = make('Bean stew', 45, 30, g.resources[1]);
  const release = newStep(); Object.assign(release, { name: 'Pressure release', kind: 'release', minutes: 20, resources: [g.resources[1].id] }); stew.steps.push(release);
  make('Sunday baked potatoes', 60, 0, g.resources[0], g.occasions[1]);
  return g;
}
