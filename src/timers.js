import { MINUTE } from './time.js';
export function timerState(step, now = Date.now()) {
  if (!step.progress) return null;
  const recipeDue = step.progress.start + step.minutes * MINUTE;
  return { recipeDue, remainingMs: Math.max(0, recipeDue - now), overdueMs: Math.max(0, now - recipeDue), complete: step.progress.end !== null };
}
export function nextAction(g, now = Date.now()) {
  if (!g.schedule) return null;
  return g.schedule.rows.find(r => { const step = g.dishes.flatMap(d => d.steps).find(s => s.id === r.stepId); return !step?.progress; }) ?? null;
}
