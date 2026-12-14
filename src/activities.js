import { localInput, parseLocal } from './time.js';
export const ACTIVITY_SCOPES = ['hands-on', 'all', 'selected'];
export function needsAttention(step) {
  return !!step.personId || (step.handsOn ?? ['prep', 'finish', 'cleanup'].includes(step.kind));
}
const handoffKinds = new Set(['prep', 'preheat', 'cook', 'reheat', 'release', 'finish', 'cleanup']);
export function newActivity(g, id) {
  return { id, name: 'Lunch', repeat: 'daily', date: localInput(g.planningStart, g.zone).slice(0, 10),
    startTime: '12:00', endTime: '13:00', scope: 'hands-on', personIds: [], resourceIds: [] };
}
export function validateActivities(g) {
  const activities = g.activities ?? [], issues = [];
  if (!Array.isArray(activities) || activities.length > 100) return ['Use at most 100 blocked activities.'];
  const time = value => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  for (const a of activities) {
    if (!a || typeof a !== 'object') { issues.push('Invalid blocked activity.'); continue; }
    if (typeof a.id !== 'string' || !a.id || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 300) issues.push('Every blocked activity needs an ID and name.');
    if (!['once', 'daily'].includes(a.repeat) || !ACTIVITY_SCOPES.includes(a.scope) || !time(a.startTime) || !time(a.endTime) || a.startTime === a.endTime) issues.push(`Invalid time, repeat or scope for ${a.name}.`);
    if (a.repeat === 'once') {
      try { parseLocal(`${a.date}T12:00`, g.zone); } catch { issues.push(`Choose a valid date for ${a.name}.`); }
    }
    if (!Array.isArray(a.personIds) || !a.personIds.every(id => g.people.some(p => p.id === id)) || !Array.isArray(a.resourceIds) || !a.resourceIds.every(id => g.resources.some(r => r.id === id))) issues.push(`Missing cook/appliance in ${a.name}.`);
    if (a.scope === 'selected' && !a.personIds?.length && !a.resourceIds?.length) issues.push(`Select at least one cook or appliance for ${a.name}.`);
  }
  return issues;
}
export function expandActivities(g) {
  if (!(g.activities ?? []).length) return [];
  const lastTarget = Math.max(g.planningStart, ...g.occasions.map(o => o.servingAt), ...g.dishes.map(d => d.servingAt ?? 0));
  const firstDay = Date.parse(localInput(g.planningStart, g.zone).slice(0, 10) + 'T00:00Z') - 86400000;
  const lastDay = Date.parse(localInput(lastTarget, g.zone).slice(0, 10) + 'T00:00Z');
  if (lastDay - firstDay > 366 * 86400000 && g.activities.some(a => a.repeat === 'daily')) throw Error('Daily activity blocks support a planning horizon of up to one year. Move the earliest planning start closer to the gathering.');
  const blocks = [];
  for (const a of g.activities) {
    const days = a.repeat === 'once' ? [Date.parse(a.date + 'T00:00Z')] : Array.from({ length: Math.floor((lastDay - firstDay) / 86400000) + 1 }, (_, i) => firstDay + i * 86400000);
    for (const day of days) {
      const date = new Date(day).toISOString().slice(0, 10);
      const endDate = new Date(day + (a.endTime < a.startTime ? 86400000 : 0)).toISOString().slice(0, 10);
      let start, end;
      try { start = parseLocal(`${date}T${a.startTime}`, g.zone); end = parseLocal(`${endDate}T${a.endTime}`, g.zone); }
      catch (e) { throw Error(`${a.name} on ${date}: ${e.message}`); }
      if (end > g.planningStart && start < lastTarget) blocks.push({ ...a, instanceId: `${a.id}:${date}`, start, end });
    }
  }
  return blocks.sort((a, b) => a.start - b.start);
}
export function activityConflict(row, activity) {
  const overlaps = row.start < activity.end && row.end > activity.start;
  if (!overlaps) return false;
  if (activity.scope === 'all') return true;
  if (activity.scope === 'selected') return activity.resourceIds.some(id => row.resources.includes(id)) || (row.personId && activity.personIds.includes(row.personId));
  if (needsAttention(row)) return true;
  // Unattended cooking may span a meal, but loading/unloading/checking requires
  // the family to be available at each handoff. Passive storage has no handoff.
  return handoffKinds.has(row.kind) && ((row.start >= activity.start && row.start < activity.end) || (row.end > activity.start && row.end < activity.end));
}
