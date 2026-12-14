import { newGathering, newDish, newStep } from '../src/model.js';
export const T = Date.UTC(2027, 0, 2, 18), M = 60000;
export function gathering() {
  const g = newGathering(); g.zone = 'UTC'; g.occasions[0].servingAt = T; g.planningStart = T - 3 * 86400000; return g;
}
export function dish(g, name, minutes = 60, holdMinutes = 0) {
  const d = newDish(g); Object.assign(d, { name, canHold: holdMinutes > 0, holdMinutes, holdMethod: holdMinutes ? 'Covered off oven' : '' }); d.steps[0].minutes = minutes; g.dishes.push(d); return d;
}
export function step(d, kind, minutes, resources = []) {
  const s = newStep(); Object.assign(s, { name: kind, kind, minutes, resources }); d.steps.push(s); return s;
}
