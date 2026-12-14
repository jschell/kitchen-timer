import { newGathering, newDish, newStep, exampleGathering, validate, paddedMinutes, target, uid, clone, KINDS } from './model.js';
import { MINUTE, localInput, parseLocal, formatTime, duration } from './time.js';
import { listGatherings, saveGathering, deleteGathering, StaleRevisionError } from './storage.js';
import { exportDocument, parseImport, importedCopy, MAX_IMPORT_BYTES } from './transfer.js';
import { timerState } from './timers.js';
import { setupPWA } from './pwa.js';
import { newActivity, expandActivities, needsAttention } from './activities.js';

const app = document.querySelector('#app'), dialog = document.querySelector('#editor');
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const option = (value, name, selected) => `<option value="${esc(value)}"${selected ? ' selected' : ''}>${esc(name)}</option>`;
const btn = (action, text, cls = '', id = '') => `<button type="button" data-action="${action}"${id ? ` data-id="${esc(id)}"` : ''} class="${cls}">${text}</button>`;
const numberField = (name, label, value, min, max, placeholder = '') => `<label>${label}<input name="${name}" type="number" min="${min}" max="${max}" step="1" value="${value ?? ''}" placeholder="${placeholder}"${value !== null ? ' required' : ''}></label>`;
const dateField = (name, label, t, zone, required = true) => `<label>${label}<input type="datetime-local" name="${name}" value="${t == null ? '' : localInput(t, zone)}"${required ? ' required' : ''}></label>`;
let quarantined = [];
let gatherings = [], g = null, tab = 'plan', view = 'list', occasionFilter = '', saveError = '', stale = false, busy = false;
let preview = null, draft = null, modalKind = '', importPreview = null, entityType = '', worker = null, requestId = 0;
let saving = false;
let wakeLock = null, alertsEnabled = false, audioContext = null;
const alerted = new Set();
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('gather-revisions') : null;
channel?.addEventListener('message', ({ data }) => {
  if (g?.id === data.id && data.revision !== g.revision) { stale = true; notice('This gathering changed in another tab. Export any unsaved edits, then reload the saved version.', true); render(); }
  refreshList().catch(() => {});
});
function notice(text, error = false) {
  const node = document.querySelector('#notice'); node.textContent = text; node.hidden = !text; node.classList.toggle('error', error);
}
async function refreshList() {
  const records = await listGatherings(); quarantined = [];
  gatherings = records.filter(record => { try { if (!validate(record).length) return true; } catch {} quarantined.push(record); return false; });
}
async function persist({ rerender = true } = {}) {
  if (saving) return false;
  if (stale) { saveError = 'Changed in another tab · export edits or reload'; if (rerender) render(); return false; }
  saving = true;
  try {
    g = await saveGathering(g); saveError = ''; channel?.postMessage({ id: g.id, revision: g.revision });
    try { await refreshList(); } catch { gatherings = [...gatherings.filter(x => x.id !== g.id), clone(g)]; }
    if (rerender) render(); return true;
  } catch (error) {
    stale = error instanceof StaleRevisionError; saveError = error.message;
    notice(`Not saved: ${error.message} Your current edits remain available for export.`, true);
    if (rerender) render(); return false;
  } finally { saving = false; }
}
function invalidate() { if (g.schedule) g.schedule.stale = true; preview = null; }
function findStep(id) { for (const d of g.dishes) { const s = d.steps.find(s => s.id === id); if (s) return { d, s }; } return {}; }
function display(t) { return formatTime(t, g.zone); }
function planRows() { return g.schedule?.rows ?? []; }
function saveStatus() { return `<p class="save-state ${saveError ? 'error' : ''}">${saveError ? esc(saveError) : `Saved locally · ${new Date(g.updatedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`} ${stale ? btn('reload', 'Reload saved version', 'small') : ''}</p>`; }
function render() {
  let recovery = document.querySelector('#recovery');
  if (!recovery) { recovery = document.createElement('div'); recovery.id = 'recovery'; recovery.className = 'notice error'; document.querySelector('#notice').after(recovery); }
  recovery.hidden = !quarantined.length;
  if (quarantined.length) recovery.innerHTML = `${quarantined.length} saved gathering(s) could not be read. They remain untouched. ${btn('export-recovery', 'Export recovery data', 'small')}`;
  if (!g) {
    app.innerHTML = `<section class="welcome"><p class="eyebrow">A calmer kitchen</p><h1>Everything ready.<br>A little breathing room.</h1><p>One oven, a full menu, and everyone coming over. Work back from serving time and make a plan that gives every dish its place.</p><div class="actions">${btn('new', 'Plan a gathering', 'primary')}${btn('example', 'Try a weekend menu')}${btn('import', 'Import a plan')}</div><p class="caption">Works offline after setup. Your plans stay on this browser.</p></section>`; return;
  }
  const first = [...g.occasions].sort((a, b) => a.servingAt - b.servingAt)[0];
  const unfinished = g.dishes.flatMap(d => d.steps).filter(s => s.progress?.end == null).length;
  app.innerHTML = `<div class="topbar"><label>Your gatherings<select id="gathering-select">${gatherings.map(x => option(x.id, x.name, x.id === g.id)).join('')}${!gatherings.some(x => x.id === g.id) ? option(g.id, g.name, true) : ''}</select></label><div class="actions">${btn('new', '+ New')}${btn('import', 'Import')}${btn('export', 'Export backup')}${btn('print', 'Print')}${btn('more', 'Manage')}</div></div>
    <section class="hero"><div><p class="eyebrow">Bring it all to the table</p><h1>${esc(g.name)}</h1><p>${first ? esc(display(first.servingAt)) : 'Add a serving occasion'}</p><p class="summary">${g.occasions.length} serving occasion${g.occasions.length === 1 ? '' : 's'} · ${g.dishes.length} dishes · ${g.resources.length} appliances · ${esc(g.zone)}</p><div class="actions hero-actions">${btn('settings', 'Serving times & buffers', 'small')}${btn('activities', 'Meals & breaks', 'small')}${btn('generate', 'Schedule all dishes', 'small')}</div></div><div class="hero-clock"><strong>${g.dishes.length}</strong><span>on the menu</span></div></section>
    ${startSummary(g.schedule)}<nav class="tabs" role="tablist" aria-label="Planner views"><button role="tab" id="tab-plan" aria-controls="panel" aria-selected="${tab === 'plan'}" data-action="tab-plan">Plan the menu</button><button role="tab" id="tab-cook" aria-controls="panel" aria-selected="${tab === 'cook'}" data-action="tab-cook">Cooking plan${unfinished ? ` · ${unfinished}` : ''}</button></nav>
    <section id="panel" role="tabpanel" aria-labelledby="tab-${tab}">${tab === 'plan' ? menuView() : cookingView()}</section>`;
  if (busy) app.querySelectorAll('[data-action="generate"]').forEach(b => { b.disabled = true; b.textContent = 'Finding a place for everything…'; });
  tick();
}
function menuView() {
  return `<div class="grid"><div><section class="card"><div class="section-title"><h2>On the menu</h2>${btn('dish-add', '+ Add dish', 'primary')}</div><p class="caption">Give each dish a serving time. We’ll find its place in the kitchen.</p>
    ${g.dishes.length ? g.dishes.map(d => `<article class="dish"><div class="dish-head"><div><h3>${esc(d.name)}</h3><p>${esc(display(target(g, d)))} · ${d.servings} serving${d.servings === 1 ? '' : 's'}</p><p class="muted">${esc(d.steps.map(s => `${s.name} ${duration(s.minutes)}`).join(' → '))}</p></div><div class="dish-buttons">${btn('dish-edit', 'Edit', 'small', d.id)}${btn('dish-copy', 'Duplicate', 'small', d.id)}${btn('dish-delete', 'Remove', 'small danger', d.id)}</div></div><div class="chips"><span class="chip">${esc(duration(d.steps.reduce((a, s) => a + paddedMinutes(g, s), 0)))} reserved</span><span class="chip ${d.canHold === null ? 'amber' : ''}">${d.canHold === null ? 'Holding rule needed' : d.canHold ? `Can wait ${esc(duration(d.holdMinutes))}` : 'Serve immediately'}</span>${[...new Set(d.steps.flatMap(s => s.resources))].map(id => `<span class="chip">${esc(g.resources.find(r => r.id === id)?.name)}</span>`).join('')}</div>${d.canHold ? `<p class="caption">${esc(d.holdMethod)}</p>` : ''}</article>`).join('') : `<div class="empty"><div class="illustration" aria-hidden="true">◌</div><h2>What are we making?</h2><p class="muted">Start with the dishes. Add detailed steps as you go.</p>${btn('dish-add', 'Add the first dish', 'primary')}</div>`}</section>
    <section class="card"><div class="section-title"><h2>A place in the schedule</h2>${btn('generate', g.schedule ? 'Preview updated plan' : 'Build cooking plan', 'primary')}</div><p class="caption">Checks all dishes and days together. Equipment is reserved exclusively, including your planning allowances.</p>${g.schedule ? `<p><span class="chip ${g.schedule.stale ? 'amber' : ''}">${g.schedule.stale ? 'Needs replanning' : 'Plan accepted'}</span> ${btn('tab-cook', 'View cooking plan', 'small')}</p>` : ''}${saveStatus()}</section></div>
    <aside class="sidebar">${settingsCard()}${activitiesCard()}${equipmentCard('resources', 'Your kitchen')}${equipmentCard('people', 'Who’s cooking?')}<section class="card"><h2>Make room for the real world</h2><p class="caption">Explicit holding and storage steps reserve the equipment they use. A rest off the oven frees it for the next dish.</p></section></aside></div>`;
}
function settingsCard() {
  return `<section class="card"><div class="section-title"><h2>At the table</h2>${btn('settings', 'Edit', 'small')}</div>${g.occasions.map(o => `<div class="equipment"><div><p><strong>${esc(o.name)}</strong></p><p class="caption">${esc(display(o.servingAt))}</p></div></div>`).join('')}<div class="chips"><span class="chip">${g.gapMinutes}m between items</span><span class="chip">+${g.extraPerHour}m / cooking hour</span></div><p class="caption">Planning allowed from: ${esc(display(g.planningStart))}</p></section>`;
}
function activityDescription(a) {
  return `${a.repeat === 'daily' ? 'Every day' : a.date} · ${a.startTime}–${a.endTime}${a.endTime < a.startTime ? ' (+1 day)' : ''} · ${a.scope === 'hands-on' ? 'Family break' : a.scope === 'all' ? 'All kitchen work blocked' : 'Selected cooks / appliances'}`;
}
function activitiesCard() {
  return `<section class="card"><div class="section-title"><h2>Meals & breaks</h2>${btn('activity-add', '+ Add block', 'small')}</div><p class="caption">Time for the rest of the day. Daily blocks repeat across the whole gathering.</p>${(g.activities ?? []).map(a => `<div class="equipment"><div><p><strong>${esc(a.name)}</strong></p><p class="caption">${esc(activityDescription(a))}</p></div>${btn('activity-edit', 'Edit', 'small', a.id)}</div>`).join('') || '<p class="caption">No time blocked yet.</p>'}${btn('activity-presets', 'Add daily meal blocks', 'small')}</section>`;
}
function startSummary(plan) {
  if (!plan?.rows?.length) return '';
  const earlier = plan.earliestPlan;
  return `<section class="start-summary ${plan.stale ? 'is-stale' : ''}" aria-label="Cooking start times"><div><p class="eyebrow">${plan.stale ? 'Previous plan · needs replanning' : 'First task in this plan'}</p><strong data-first-start>${esc(display(Math.min(...plan.rows.map(r => r.start))))}</strong></div><div><p class="eyebrow">${earlier?.earliestComplete ? 'Earliest feasible start' : 'Earliest feasible start found'}</p><strong data-earliest-start>${earlier?.rows?.length ? esc(display(Math.min(...earlier.rows.map(r => r.start)))) : 'Preview a new plan to calculate'}</strong><p class="caption">${earlier?.earliestComplete ? 'Respects holding limits, activities and shared resources.' : earlier ? 'A valid earlier option. Search limit reached; an earlier start may exist.' : ''}</p></div></section>`;
}
function visibleActivities() {
  try { return expandActivities(g); } catch { return []; }
}
function equipmentCard(type, title) {
  return `<section class="card"><div class="section-title"><h2>${title}</h2>${btn(type === 'resources' ? 'resource-add' : 'person-add', '+ Add', 'small')}</div>${g[type].length ? g[type].map(r => `<div class="equipment"><div><p><strong>${esc(r.name)}</strong></p><p class="caption">${type === 'resources' ? `${r.gapMinutes ?? g.gapMinutes}m gap · ` : ''}${r.windows.length ? `${r.windows.length} availability window(s)` : 'Available throughout plan'}</p></div>${btn(type === 'resources' ? 'resource-edit' : 'person-edit', 'Edit', 'small', r.id)}</div>`).join('') : '<p class="caption">Optional: assign hands-on steps to prevent overlapping work.</p>'}</section>`;
}
function cookingView() {
  const rows = planRows().filter(r => !occasionFilter || g.dishes.find(d => d.id === r.dishId)?.occasionId === occasionFilter);
  const next = planRows().find(r => !findStep(r.stepId).s?.progress);
  return `<div class="grid"><div><section class="card"><div class="section-title"><h2>The cooking plan</h2>${btn('generate', 'Preview replan', 'primary')}</div>${g.schedule?.stale ? '<div class="alert">Inputs or actual progress changed. This is the previous plan. Preview and accept a new schedule before starting more steps.</div>' : ''}${!g.schedule ? '<div class="empty"><h2>Let’s work backward.</h2><p class="muted">Build a plan to see when each dish needs to start.</p></div>' : ''}
    <div class="schedule-tools"><label>Show serving occasion<select id="occasion-filter">${option('', 'All occasions', !occasionFilter)}${g.occasions.map(o => option(o.id, o.name, occasionFilter === o.id)).join('')}</select></label>${btn('view-list', 'Checklist', view === 'list' ? 'primary' : '')}${btn('view-timeline', 'Appliances', view === 'timeline' ? 'primary' : '')}</div>
    ${view === 'list' ? checklist(rows) : timeline(rows)}${saveStatus()}</section></div><aside class="sidebar">${next ? `<section class="card next-card"><p class="eyebrow">Up next in the accepted plan</p><h2>${esc(next.dishName)}</h2><p>${esc(next.stepName)} · ${esc(display(next.start))}</p></section>` : ''}<section class="card"><h2>While you cook</h2><p class="caption">Recipe timers exclude the planning allowance. Check doneness yourself. Timer alerts require this app to remain open and active.</p><label class="check"><input id="alerts" type="checkbox" ${alertsEnabled ? 'checked' : ''}>Sound and notification alerts while open</label><label class="check" style="margin-top:14px"><input id="wake" type="checkbox" ${wakeLock ? 'checked' : ''}>Keep screen awake when supported</label>${btn('reset-progress', 'Reset cooking progress', 'small danger')}</section>${settingsCard()}${activitiesCard()}</aside></div>`;
}
function checklist(rows, { previewing = false } = {}) {
  let day = '';
  const events = [...rows, ...visibleActivities().map(a => ({ ...a, isActivity: true }))].sort((a, b) => a.start - b.start || Number(b.isActivity ?? false) - Number(a.isActivity ?? false));
  return events.map(r => {
    if (r.isActivity) {
      const key = localInput(r.start, g.zone).slice(0, 10), heading = day === key ? '' : `<h3 class="day-label">${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, weekday: 'long', month: 'long', day: 'numeric' }).format(r.start))}</h3>`; day = key;
      return `${heading}<article class="activity-row"><time>${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, hour: 'numeric', minute: '2-digit' }).format(r.start))}–${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, hour: 'numeric', minute: '2-digit' }).format(r.end))}</time><div><strong>${esc(r.name)}</strong><p class="caption">${r.scope === 'hands-on' ? 'Family break · unattended cooking may continue' : r.scope === 'all' ? 'Kitchen unavailable' : 'Selected cooks / appliances unavailable'}</p></div></article>`;
    }
    const { s, d } = findStep(r.stepId); if (!s) return '';
    const currentDay = localInput(r.start, g.zone).slice(0, 10), heading = day === currentDay ? '' : `<h3 class="day-label">${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, weekday: 'long', month: 'long', day: 'numeric' }).format(r.start))}</h3>`; day = currentDay;
    const index = d.steps.indexOf(s), priorComplete = index === 0 || d.steps[index - 1].progress?.end != null;
    const depsComplete = s.dependsOn.every(id => findStep(id).s?.progress?.end != null);
    return `${heading}<article class="schedule-row ${s.progress?.end != null ? 'done' : s.progress ? 'running' : ''}"><time>${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, hour: 'numeric', minute: '2-digit' }).format(r.start))}<br><span class="caption">to ${esc(new Intl.DateTimeFormat('en', { timeZone: g.zone, hour: 'numeric', minute: '2-digit' }).format(r.end))}</span></time><div><h3>${esc(d.name)} · ${esc(s.name)}</h3><p>${esc(s.resources.map(id => g.resources.find(r => r.id === id)?.name).join(', ') || 'Off appliance')}${s.mode ? ` · ${esc(s.mode)}` : ''}${s.personId ? ` · ${esc(g.people.find(p => p.id === s.personId)?.name)}` : ''}</p><p>${duration(s.minutes)} recipe${r.extraMinutes ? ` + ${duration(r.extraMinutes)} planning allowance` : ''}${s.pinnedStart !== null ? ' · Pinned' : ''}</p><p class="caption">Serve: ${esc(display(target(g, d)))}</p>${!previewing && !s.progress ? `<span class="caption" data-due-step="${esc(s.id)}" data-due-at="${r.start}"></span>` : ''}${s.progress ? `<span class="timer" data-timer="${esc(s.id)}"></span>` : ''}</div>${previewing ? '' : `<div class="row-actions">${s.progress?.end != null ? '<span class="chip">Completed</span>' : s.progress ? btn('step-done', 'Done', 'primary small', s.id) : `<button type="button" data-action="step-start" data-id="${esc(s.id)}" class="small primary" ${!priorComplete || !depsComplete || g.schedule?.stale || stale ? 'disabled' : ''}>Start</button>${btn('step-pin', s.pinnedStart === null ? 'Pin' : 'Unpin', 'small', s.id)}`}</div>`}</article>`;
  }).join('');
}
function timeline(rows) {
  return `<section class="activity-timeline"><h3>Blocked activities</h3>${visibleActivities().map(a => `<p class="caption"><strong>${esc(a.name)}</strong> · ${esc(display(a.start))}–${esc(display(a.end))}</p>`).join('') || '<p class="caption">No blocked activities.</p>'}</section><div class="timeline">${g.resources.map(resource => {
    const reservations = rows.filter(r => r.resources.includes(resource.id));
    return `<section class="timeline-lane"><h3>${esc(resource.name)} · ${resource.gapMinutes ?? g.gapMinutes}m between items</h3><div class="timeline-blocks">${reservations.map((r, i) => `${i ? `<span class="timeline-gap">${duration(Math.max(0, (r.start - reservations[i - 1].end) / MINUTE))}<br>between</span>` : ''}<div class="timeline-block"><strong>${esc(r.dishName)}</strong>${esc(r.stepName)}<br>${esc(display(r.start))}<br>to ${esc(display(r.end))}</div>`).join('') || '<p class="caption">No reservations</p>'}</div></section>`;
  }).join('')}</div>`;
}
function openDialog(title, body, footer) {
  dialog.innerHTML = `<form id="edit-form"><div class="dialog-head"><h2 id="dialog-title">${esc(title)}</h2>${btn('close-dialog', '✕', 'text-button')}</div><div class="dialog-body"><div id="form-error" class="form-error" role="alert"></div>${body}</div><div class="dialog-footer">${footer ?? `${btn('close-dialog', 'Cancel')}<button class="primary" type="submit">Save changes</button>`}</div></form>`;
  if (!dialog.open) dialog.showModal();
}
function formError(error) { document.querySelector('#form-error').textContent = error.message ?? error; }
function openSettings() {
  modalKind = 'settings'; draft = clone(g); renderSettings();
}
function renderSettings() {
  openDialog('Gathering & serving times', `<div class="field-grid"><label class="wide">Gathering name<input name="name" value="${esc(draft.name)}" maxlength="300" required></label><label>Event time zone<input name="zone" value="${esc(draft.zone)}" required aria-describedby="zone-help"></label>${dateField('planningStart', 'Earliest planning start', draft.planningStart, draft.zone)}${numberField('gapMinutes', 'Minutes between appliance items', draft.gapMinutes, 0, 240)}${numberField('extraPerHour', 'Extra minutes per cooking hour', draft.extraPerHour, 0, 60)}</div><p id="zone-help" class="caption">Use an IANA zone such as America/Los_Angeles. Editing the zone interprets the dates below in that zone. Repeated or missing clock-change times are rejected.</p><p class="caption">Example: 120 recipe minutes + 20 extra minutes = 140 reserved. Then a 20-minute gap before the next item on that appliance.</p><h3>Serving occasions</h3>${draft.occasions.map((o, i) => `<fieldset data-occasion="${i}"><legend>Occasion ${i + 1}</legend><div class="field-grid"><label>Label<input name="occasionName${i}" value="${esc(o.name)}" maxlength="300" required></label>${dateField(`occasionAt${i}`, 'Serving date & time', o.servingAt, draft.zone)}</div>${btn('occasion-remove', 'Remove occasion', 'small danger', String(i))}</fieldset>`).join('')}${btn('occasion-add', '+ Add serving occasion')}`);
}
function collectSettings() {
  const f = new FormData(document.querySelector('#edit-form')), zone = String(f.get('zone')).trim();
  Object.assign(draft, { name: String(f.get('name')).trim(), zone,
    planningStart: parseLocal(f.get('planningStart'), zone), gapMinutes: Number(f.get('gapMinutes')), extraPerHour: Number(f.get('extraPerHour')) });
  draft.occasions.forEach((o, i) => { o.name = String(f.get(`occasionName${i}`)).trim(); o.servingAt = parseLocal(f.get(`occasionAt${i}`), zone); });
}
function openDish(id) { modalKind = 'dish'; draft = id ? clone(g.dishes.find(d => d.id === id)) : newDish(g); renderDish(); }
function renderDish() {
  const allSteps = [...g.dishes.filter(d => d.id !== draft.id).flatMap(d => d.steps.map(s => ({ ...s, dish: d.name }))), ...draft.steps.map(s => ({ ...s, dish: draft.name || 'This dish' }))];
  openDialog(draft.name ? 'Edit dish' : 'Add a dish', `<div class="field-grid"><label>Dish name<input name="name" value="${esc(draft.name)}" maxlength="300" required autofocus></label>${numberField('servings', 'Servings / quantity', draft.servings, 1, 10000)}<label>Serving occasion<select name="occasionId">${option('', 'Own serving date/time', !draft.occasionId)}${g.occasions.map(o => option(o.id, `${o.name} · ${display(o.servingAt)}`, o.id === draft.occasionId)).join('')}</select></label>${dateField('servingAt', 'Own serving time (optional override)', draft.servingAt, g.zone, false)}<label>Can wait before serving?<select name="canHold">${option('', 'Choose a holding rule', draft.canHold === null)}${option('false', 'No — serve immediately', draft.canHold === false)}${option('true', 'Yes — enter limit and method', draft.canHold === true)}</select></label>${numberField('holdMinutes', 'Maximum finish-to-serving wait (minutes)', draft.holdMinutes, 0, 10080)}<label class="wide">Holding method / recipe guidance<input name="holdMethod" value="${esc(draft.holdMethod)}" maxlength="2000" placeholder="E.g. covered, off the oven"></label></div><p class="caption">If holding occupies equipment, add an explicit hold step with that appliance selected. For make-ahead cooking, add cooling, storage and reheating steps. Steps follow consecutively; waiting must be explicit.</p><h3>Preparation & cooking steps</h3>${draft.steps.map((s, i) => `<fieldset class="step-card" data-step="${i}"><legend>Step ${i + 1}${s.progress ? ' · actual work recorded' : ''}</legend><div class="step-heading"><strong>${esc(s.name)}</strong><div class="actions">${i ? btn('step-up', '↑ Move up', 'small', String(i)) : ''}${btn('step-remove', 'Remove', 'small danger', String(i))}</div></div><div class="field-grid"><label>Step name<input name="stepName${i}" value="${esc(s.name)}" maxlength="300" required></label><label>Step type<select name="kind${i}">${KINDS.map(k => option(k, k[0].toUpperCase() + k.slice(1), k === s.kind)).join('')}</select></label>${numberField(`minutes${i}`, 'Recipe / step duration (minutes)', s.minutes, 1, 10080)}<label>Temperature / appliance mode<input name="mode${i}" value="${esc(s.mode)}" maxlength="300" placeholder="E.g. 375°F, pressure cook"></label>${numberField(`extra${i}`, 'Extra cooking minutes/hour override', s.extraPerHour, 0, 60, `Inherit ${g.extraPerHour}`)}<label>Attention during this step<select name="handsOn${i}">${option('auto', 'Automatic for this step type', s.handsOn == null)}${option('true', 'Needs attention throughout', s.handsOn === true)}${option('false', 'Unattended between handoffs', s.handsOn === false)}</select></label><label>Hands-on cook<select name="person${i}">${option('', 'Unassigned / unattended', !s.personId)}${g.people.map(p => option(p.id, p.name, p.id === s.personId)).join('')}</select></label></div><p class="caption">Appliances occupied for this entire step (none = off appliance)</p><div class="checkboxes">${g.resources.map(r => `<label class="check"><input type="checkbox" name="resource${i}" value="${esc(r.id)}" ${s.resources.includes(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('') || '<p class="caption">Add appliances in Your kitchen.</p>'}</div><details><summary>Additional dependencies & pinned start</summary><p class="caption">Previous steps in this dish are already dependencies. Select additional steps that must finish before this one. Use Ctrl/Cmd to select more than one on desktop.</p><label>Also wait for<select name="deps${i}" multiple>${allSteps.filter(x => x.id !== s.id).map(x => option(x.id, `${x.dish} · ${x.name}`, s.dependsOn.includes(x.id))).join('')}</select></label>${dateField(`pin${i}`, 'Pinned start (optional)', s.pinnedStart, g.zone, false)}</details></fieldset>`).join('')}${btn('step-add', '+ Add step')}<label style="margin-top:20px">Notes<textarea name="notes" maxlength="5000">${esc(draft.notes)}</textarea></label>`);
}
function collectDish() {
  const f = new FormData(document.querySelector('#edit-form'));
  Object.assign(draft, { name: String(f.get('name')).trim(), servings: Number(f.get('servings')), occasionId: f.get('occasionId') || null,
    servingAt: f.get('servingAt') ? parseLocal(f.get('servingAt'), g.zone) : null, canHold: f.get('canHold') === '' ? null : f.get('canHold') === 'true',
    holdMinutes: Number(f.get('holdMinutes')), holdMethod: String(f.get('holdMethod')).trim(), notes: String(f.get('notes')) });
  draft.steps.forEach((s, i) => Object.assign(s, { name: String(f.get(`stepName${i}`)).trim(), kind: f.get(`kind${i}`), minutes: Number(f.get(`minutes${i}`)), mode: String(f.get(`mode${i}`)),
    handsOn: f.get(`handsOn${i}`) === 'auto' ? null : f.get(`handsOn${i}`) === 'true', extraPerHour: f.get(`extra${i}`) === '' ? null : Number(f.get(`extra${i}`)), personId: f.get(`person${i}`) || null,
    resources: f.getAll(`resource${i}`), dependsOn: f.getAll(`deps${i}`), pinnedStart: f.get(`pin${i}`) ? parseLocal(f.get(`pin${i}`), g.zone) : null }));
}
function openEntity(type, id) {
  modalKind = 'entity'; entityType = type;
  draft = id ? clone(g[type].find(r => r.id === id)) : { id: uid(), name: '', windows: [], ...(type === 'resources' ? { gapMinutes: null } : {}) };
  renderEntity();
}
function renderEntity() {
  openDialog(entityType === 'resources' ? 'Appliance & availability' : 'Cook & availability', `<div class="field-grid"><label>Name<input name="name" value="${esc(draft.name)}" maxlength="300" required placeholder="${entityType === 'resources' ? 'Oven, slow cooker…' : 'Family member…'}"></label>${entityType === 'resources' ? numberField('gap', 'Gap minutes override (blank inherits)', draft.gapMinutes, 0, 240, `Inherit ${g.gapMinutes}`) : ''}</div><p class="caption">Each appliance entry is one physical device. Add a second entry for a second oven. One Instant Pot with several modes remains one entry.</p><h3>Availability windows</h3><p class="caption">No windows means available throughout the plan. Otherwise, each reservation must fit inside a window.</p>${draft.windows.map((w, i) => `<div class="window-row">${dateField(`start${i}`, 'Available from', w.start, g.zone)}${dateField(`end${i}`, 'Until', w.end, g.zone)}${btn('window-remove', 'Remove', 'small danger', String(i))}</div>`).join('')}${btn('window-add', '+ Add availability window')}`, `${btn('entity-delete', 'Delete', 'danger') }<div class="actions">${btn('close-dialog', 'Cancel')}<button class="primary" type="submit">Save</button></div>`);
}
function collectEntity() {
  const f = new FormData(document.querySelector('#edit-form')); draft.name = String(f.get('name')).trim();
  if (entityType === 'resources') draft.gapMinutes = f.get('gap') === '' ? null : Number(f.get('gap'));
  draft.windows.forEach((w, i) => { w.start = parseLocal(f.get(`start${i}`), g.zone); w.end = parseLocal(f.get(`end${i}`), g.zone); });
}
function openActivity(id) {
  modalKind = 'activity'; draft = id ? clone((g.activities ?? []).find(a => a.id === id)) : newActivity(g, uid());
  openDialog(id ? 'Edit blocked activity' : 'Block time for an activity', `<div class="field-grid"><label class="wide">Activity name<input name="name" value="${esc(draft.name)}" maxlength="300" required></label><label>Repeat<select name="repeat">${option('daily', 'Every day in this gathering', draft.repeat === 'daily')}${option('once', 'On one date', draft.repeat === 'once')}</select></label><label data-once-date ${draft.repeat === 'daily' ? 'hidden' : ''}>Date for a one-time block<input type="date" name="date" value="${esc(draft.date)}" ${draft.repeat === 'once' ? 'required' : ''}></label><label>Start time<input type="time" name="startTime" value="${draft.startTime}" required></label><label>End time<input type="time" name="endTime" value="${draft.endTime}" required></label><label class="wide">What is unavailable?<select name="scope">${option('hands-on', 'All cooks — unattended cooking may continue', draft.scope === 'hands-on')}${option('all', 'All kitchen work and appliances', draft.scope === 'all')}${option('selected', 'Only selected cooks or appliances', draft.scope === 'selected')}</select></label></div><p class="caption">Times use ${esc(g.zone)}. An end time earlier than the start continues into the next day. Family breaks keep preparation and cooking handoffs outside the break. A cook assigned to a step is occupied throughout it.</p><details ${draft.scope === 'selected' ? 'open' : ''}><summary>Cooks / appliances for a selected block</summary><div class="checkboxes">${g.people.map(p => `<label class="check"><input type="checkbox" name="personIds" value="${esc(p.id)}" ${draft.personIds.includes(p.id) ? 'checked' : ''}>${esc(p.name)}</label>`).join('')}${g.resources.map(r => `<label class="check"><input type="checkbox" name="resourceIds" value="${esc(r.id)}" ${draft.resourceIds.includes(r.id) ? 'checked' : ''}>${esc(r.name)}</label>`).join('')}</div></details>`, `${id ? btn('activity-delete', 'Delete block', 'danger', id) : btn('close-dialog', 'Cancel')}<button type="submit" class="primary">Save block</button>`);
}
function collectActivity() {
  const f = new FormData(document.querySelector('#edit-form'));
  Object.assign(draft, { name: String(f.get('name')).trim(), repeat: f.get('repeat'), date: f.get('date'), startTime: f.get('startTime'), endTime: f.get('endTime'), scope: f.get('scope'), personIds: f.getAll('personIds'), resourceIds: f.getAll('resourceIds') });
}
async function generate() {
  if (busy) return;
  busy = true; render(); notice('');
  try {
    worker?.terminate(); worker = new Worker(new URL('./scheduler-worker.js', import.meta.url), { type: 'module' });
    const id = ++requestId, input = clone(g);
    preview = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => { worker.terminate(); reject(Error('The scheduler took too long. Simplify the menu or narrow availability, then try again.')); }, 20000);
      worker.onerror = () => { clearTimeout(timeout); reject(Error('The scheduling worker could not load. Reconnect and reload the app to retry.')); };
      worker.onmessage = ({ data }) => { if (data.id !== id) return; clearTimeout(timeout); data.error ? reject(Error(data.error)) : resolve(data.result); };
      worker.postMessage({ id, gathering: input });
    });
    modalKind = 'preview';
    const old = new Map(planRows().map(r => [r.stepId, r]));
    const changes = preview.rows.filter(r => old.has(r.stepId) && old.get(r.stepId).start !== r.start);
    openDialog(preview.status === 'ready' ? 'Your proposed cooking plan' : 'This plan needs a little room', preview.status === 'ready' ? `<p>${preview.rows.length} steps across ${g.occasions.length} serving occasion(s). ${changes.length} existing start time(s) change.</p><p class="caption">Review the proposal before replacing the accepted plan. Actual and pinned work stays fixed.</p>${changes.length ? `<details open><summary>Changed starts</summary>${changes.map(r => `<p class="caption">${esc(r.dishName)} / ${esc(r.stepName)}: ${esc(display(old.get(r.stepId).start))} → ${esc(display(r.start))}</p>`).join('')}</details>` : ''}${startSummary(preview)}${preview.earliestPlan && preview.earliestPlan.rows[0].start < preview.rows[0].start ? btn('preview-earlier', 'Review earlier-start option', 'small') : ''}${checklist(preview.rows, { previewing: true })}` : `<div class="alert error"><ul>${preview.issues.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div><p class="caption">Holding rules, temperature and recipe times are never changed automatically. Adjust the menu or constraints and try again.</p>`, `${btn('close-dialog', preview.status === 'ready' ? 'Keep previous plan' : 'Back to editing')}${preview.status === 'ready' ? btn('accept-plan', 'Accept cooking plan', 'primary') : ''}`);
  } catch (e) { notice(e.message, true); }
  finally { busy = false; worker?.terminate(); render(); }
}
function download() {
  const url = URL.createObjectURL(new Blob([exportDocument(g)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = `${g.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'gathering'}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function openImportPreview(doc) {
  importPreview = doc; modalKind = 'import'; const x = doc.gathering, existing = gatherings.find(e => e.id === x.id); doc.localRevision = existing?.revision ?? 0;
  openDialog('Import this gathering?', `<h3>${esc(x.name)}</h3><p>${x.dishes.length} dishes · ${x.occasions.length} serving occasions · ${x.resources.length} appliances</p><p class="caption">Exported ${esc(doc.exportedAt)} · ${esc(x.zone)}<br>Appliance gap: ${x.gapMinutes}m · Extra cooking: ${x.extraPerHour}m/hour</p><p>Import a copy to reuse the menu with cooking progress and pins reset. Replace preserves imported progress and replaces the matching local gathering.</p>${doc.scheduleWasStale ? '<div class="alert">This export contains an outdated plan. Regenerate after importing.</div>' : ''}${existing ? `<div class="alert">Replacing will overwrite “${esc(existing.name)}” on this browser. Export a backup first if you need its current version.</div>` : ''}`, `${btn('close-dialog', 'Cancel')}<div class="actions">${existing ? btn('import-replace', 'Replace local gathering', 'danger') : btn('import-original', 'Import with progress')}${btn('import-copy', 'Import a fresh copy', 'primary')}</div>`);
}
async function saveModal() {
  if (saving) return;
  let candidate = clone(g);
  if (modalKind === 'settings') { collectSettings(); candidate = draft; }
  if (modalKind === 'dish') {
    collectDish(); const old = candidate.dishes.findIndex(d => d.id === draft.id);
    if (old < 0) candidate.dishes.push(draft); else candidate.dishes[old] = draft;
  }
  if (modalKind === 'entity') {
    collectEntity(); const old = candidate[entityType].findIndex(r => r.id === draft.id);
    if (old < 0) candidate[entityType].push(draft); else candidate[entityType][old] = draft;
  }
  if (modalKind === 'activity') {
    collectActivity(); candidate.activities ??= [];
    const old = candidate.activities.findIndex(a => a.id === draft.id);
    if (old < 0) candidate.activities.push(draft); else candidate.activities[old] = draft;
    expandActivities(candidate);
  }
  const errors = validate(candidate); if (errors.length) throw Error(errors.join('\n'));
  g = candidate; invalidate(); dialog.close(); await persist();
}
function tick() {
  if (!g) return;
  const now = Date.now();
  document.querySelectorAll('[data-due-at]').forEach(el => { const late = now > Number(el.dataset.dueAt); el.textContent = late ? `Start overdue by ${duration((now - Number(el.dataset.dueAt)) / MINUTE)} · preview a replan if needed` : ''; el.classList.toggle('danger', late); });
  document.querySelectorAll('[data-timer]').forEach(el => {
    const { s } = findStep(el.dataset.timer); const t = s && timerState(s, now); if (!t) return;
    if (t.complete) { el.textContent = `Finished ${display(s.progress.end)}`; return; }
    const sec = Math.ceil((t.remainingMs || t.overdueMs) / 1000);
    el.textContent = `${t.overdueMs ? 'Check progress · ' : ''}${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}${t.overdueMs ? ' past recipe time' : ' until recipe check'}`;
    el.classList.toggle('overdue', t.overdueMs > 0);
    if (t.overdueMs > 0 && alertsEnabled && !alerted.has(s.id)) {
      alerted.add(s.id);
      if (audioContext) { const oscillator = audioContext.createOscillator(), gain = audioContext.createGain(); oscillator.connect(gain); gain.connect(audioContext.destination); gain.gain.value = .15; oscillator.frequency.value = 660; oscillator.start(); oscillator.stop(audioContext.currentTime + .5); }
      if ('Notification' in window && Notification.permission === 'granted') { try { new Notification('Time to check your dish', { body: `${findStep(s.id).d.name}: ${s.name}` }); } catch { /* Foreground timer remains visible on platforms without Notification(). */ } }
    }
  });
}
async function action(name, id) {
  if (saving && !['export', 'close-dialog'].includes(name)) { notice('Finishing the local save. Please try again in a moment.'); return; }
  if (name === 'close-dialog') { if (['dish', 'settings', 'entity', 'activity'].includes(modalKind) && !confirm('Discard unsaved editor changes?')) return; dialog.close(); return; }
  if (name === 'export-recovery') {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ app: 'family-kitchen-timer-recovery', records: quarantined }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = 'gather-recovery.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); return;
  }
  if (name === 'export') { if (g) download(); return; }
  if (name === 'import') { document.querySelector('#import-file').click(); return; }
  if (name === 'new' || name === 'example') {
    if (saveError && !confirm('Current edits are unsaved. Export them before switching. Continue?')) return;
    g = name === 'example' ? exampleGathering() : newGathering(); stale = false; saveError = ''; tab = 'plan'; occasionFilter = ''; await persist(); if (name === 'new') openSettings(); return;
  }
  if (name.startsWith('import-')) {
    const source = clone(importPreview.gathering);
    if (name === 'import-copy') g = importedCopy(source);
    else { const existing = gatherings.find(x => x.id === source.id); if (existing && !confirm('Replace the matching local gathering, including progress?')) return; g = source; g.revision = importPreview.localRevision; }
    stale = false; saveError = ''; occasionFilter = ''; dialog.close(); await persist(); return;
  }
  if (!g) return;
  if (name === 'reload') { await refreshList(); const saved = gatherings.find(x => x.id === g.id); g = saved ?? null; stale = false; saveError = ''; notice(''); render(); return; }
  if (name === 'print') { if (g.schedule) { tab = 'cook'; view = 'list'; occasionFilter = ''; render(); } requestAnimationFrame(() => window.print()); return; }
  if (stale && !['tab-plan', 'tab-cook', 'view-list', 'view-timeline', 'more'].includes(name)) throw Error('Reload the saved version before making more changes. Export unsaved edits first.');
  if (name.startsWith('tab-')) { tab = name.slice(4); render(); return; }
  if (name.startsWith('view-')) { view = name.slice(5); render(); return; }
  if (name === 'more') {
    modalKind = 'manage'; openDialog('Manage this gathering', `<p>JSON export includes all dishes, serving times, equipment, settings, the accepted plan and cooking progress. A fresh copy resets progress and pins.</p>`, `${btn('close-dialog', 'Close')}<div class="actions">${btn('gathering-copy', 'Duplicate gathering')}${btn('gathering-delete', 'Delete gathering', 'danger')}</div>`); return;
  }
  if (name === 'gathering-copy') { g = importedCopy(g); stale = false; dialog.close(); await persist(); return; }
  if (name === 'gathering-delete') {
    if (!confirm(`Delete “${g.name}” from this browser? Export a backup first if needed.`)) return;
    await deleteGathering(g.id, g.revision); channel?.postMessage({ id: g.id, revision: -1 }); await refreshList(); g = gatherings[0] ?? null; dialog.close(); render(); return;
  }
  if (name === 'activities') { modalKind = 'activities'; openDialog('Meals & breaks', activitiesCard(), btn('close-dialog', 'Done')); return; }
  if (name === 'activity-add' || name === 'activity-edit') return openActivity(id);
  if (name === 'activity-delete') { g.activities = g.activities.filter(a => a.id !== id); invalidate(); dialog.close(); await persist(); return; }
  if (name === 'activity-presets') {
    const candidate = clone(g); candidate.activities ??= [];
    const presets = [['Breakfast', '07:30', '08:00'], ['Lunch', '12:00', '13:00'], ['Dinner', '18:00', '19:00']];
    for (const [label, startTime, endTime] of presets) if (!candidate.activities.some(a => a.name === label && a.repeat === 'daily')) candidate.activities.push({ ...newActivity(g, uid()), name: label, startTime, endTime });
    const errors = validate(candidate, { scheduling: false }); if (errors.length) throw Error(errors.join('\n')); expandActivities(candidate);
    g = candidate; invalidate(); dialog.close(); await persist(); return;
  }
  if (name === 'settings') return openSettings();
  if (name === 'dish-add' || name === 'dish-edit') return openDish(id);
  if (name === 'resource-add' || name === 'resource-edit') return openEntity('resources', id);
  if (name === 'person-add' || name === 'person-edit') return openEntity('people', id);
  if (name === 'dish-copy') {
    const copy = clone(g.dishes.find(d => d.id === id)), map = new Map(copy.steps.map(s => [s.id, uid()]));
    copy.id = uid(); copy.name += ' (copy)';
    for (const s of copy.steps) { const old = s.id; s.id = map.get(old); s.dependsOn = s.dependsOn.map(x => map.get(x) ?? x); s.progress = null; s.pinnedStart = null; }
    g.dishes.push(copy); invalidate(); await persist(); openDish(copy.id); return;
  }
  if (name === 'dish-delete') {
    if (!confirm('Remove this dish and its cooking progress?')) return;
    const ids = new Set(g.dishes.find(d => d.id === id).steps.map(s => s.id));
    if (g.dishes.some(d => d.id !== id && d.steps.some(s => s.dependsOn.some(x => ids.has(x))))) throw Error('Other dishes depend on this dish. Remove those dependencies first.');
    g.dishes = g.dishes.filter(d => d.id !== id); invalidate(); await persist(); return;
  }
  if (name.startsWith('occasion-')) {
    collectSettings();
    if (name === 'occasion-add') draft.occasions.push({ id: uid(), name: 'Another meal', servingAt: (draft.occasions.at(-1)?.servingAt ?? Date.now()) + 86400000 });
    else {
      const o = draft.occasions[Number(id)]; if (draft.dishes.some(d => d.occasionId === o.id)) throw Error('Move the dishes assigned to this occasion before removing it.');
      draft.occasions.splice(Number(id), 1);
    }
    renderSettings(); return;
  }
  if (['step-add', 'step-remove', 'step-up'].includes(name)) {
    collectDish();
    if (name === 'step-add') draft.steps.push(newStep());
    if (name === 'step-remove') {
      if (draft.steps[Number(id)].progress) throw Error('Reset progress before removing completed or running work.');
      draft.steps.splice(Number(id), 1);
    }
    if (name === 'step-up') [draft.steps[Number(id) - 1], draft.steps[Number(id)]] = [draft.steps[Number(id)], draft.steps[Number(id) - 1]];
    renderDish(); return;
  }
  if (name.startsWith('window-')) { collectEntity(); if (name === 'window-add') draft.windows.push({ start: g.planningStart, end: Math.max(...g.occasions.map(o => o.servingAt), g.planningStart + 86400000) }); else draft.windows.splice(Number(id), 1); renderEntity(); return; }
  if (name === 'entity-delete') {
    if (g.dishes.some(d => d.steps.some(s => entityType === 'resources' ? s.resources.includes(draft.id) : s.personId === draft.id)) || (g.activities ?? []).some(a => (entityType === 'resources' ? a.resourceIds : a.personIds).includes(draft.id))) throw Error('This entry is used by a dish. Remove its assignments first.');
    g[entityType] = g[entityType].filter(x => x.id !== draft.id); invalidate(); dialog.close(); await persist(); return;
  }
  if (name === 'generate') return generate();
  if (name === 'preview-earlier') {
    const earlier = preview?.earliestPlan;
    if (!earlier?.rows?.length) return;
    const changed = earlier.rows.filter(r => planRows().some(old => old.stepId === r.stepId && old.start !== r.start));
    openDialog('Review the earlier-start option', `${startSummary({ ...earlier, earliestPlan: earlier })}<p class="caption">${changed.length} starts change from the accepted plan. All dishes, resources and activity blocks were checked together.</p>${checklist(earlier.rows, { previewing: true })}`, `${btn('close-dialog', 'Keep previous plan')}${btn('accept-earlier', 'Accept earlier-start plan', 'primary')}`); return;
  }
  if (name === 'accept-earlier') {
    if (!preview?.earliestPlan) return;
    preview = { ...preview.earliestPlan, earliestPlan: preview.earliestPlan };
    name = 'accept-plan';
  }
  if (name === 'accept-plan') {
    if (preview?.status !== 'ready') return;
    g.schedule = preview; preview = null; tab = 'cook'; dialog.close(); await persist(); return;
  }
  if (name === 'step-pin') {
    const { s } = findStep(id); s.pinnedStart = s.pinnedStart === null ? planRows().find(r => r.stepId === id).start : null; invalidate(); await persist(); return;
  }
  if (name === 'step-start') {
    const { d, s } = findStep(id), i = d.steps.indexOf(s);
    if (!g.schedule || g.schedule.stale || s.progress || (i && d.steps[i - 1].progress?.end == null) || s.dependsOn.some(x => findStep(x).s?.progress?.end == null)) throw Error('Accept a current plan and finish previous steps before starting this step.');
    s.progress = { start: Date.now(), end: null }; invalidate(); await persist(); await generate(); return;
  }
  if (name === 'step-done') { const { s } = findStep(id); if (!s.progress || s.progress.end !== null) return; s.progress.end = Date.now(); invalidate(); await persist(); await generate(); return; }
  if (name === 'reset-progress') {
    if (!confirm('Reset all cooking progress and timers? The menu and serving times stay.')) return;
    for (const d of g.dishes) for (const s of d.steps) s.progress = null; alerted.clear(); invalidate(); await persist(); return;
  }

}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-action]'); if (!b || b.disabled) return;
  Promise.resolve(action(b.dataset.action, b.dataset.id)).catch(error => dialog.open ? formError(error) : notice(error.message, true));
});
dialog.addEventListener('cancel', e => { if (['dish', 'settings', 'entity', 'activity'].includes(modalKind) && !confirm('Discard unsaved editor changes?')) e.preventDefault(); });
dialog.addEventListener('close', () => { if (!dialog.open) dialog.innerHTML = ''; });
dialog.addEventListener('submit', e => { e.preventDefault(); if (!['dish', 'settings', 'entity', 'activity'].includes(modalKind)) return; saveModal().catch(formError); });
document.addEventListener('keydown', e => {
  if (e.target.matches('[role=tab]') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
    e.preventDefault(); tab = e.key === 'Home' ? 'plan' : e.key === 'End' ? 'cook' : tab === 'plan' ? 'cook' : 'plan'; render(); document.querySelector(`#tab-${tab}`).focus();
  }
});
document.addEventListener('change', async e => {
  try {
    if (modalKind === 'activity' && e.target.name === 'repeat') { const date = dialog.querySelector('input[name=date]'); date.required = e.target.value === 'once'; date.closest('label').hidden = !date.required; }
    if (modalKind === 'activity' && e.target.name === 'scope') dialog.querySelector('details').open = e.target.value === 'selected';
    if (e.target.id === 'gathering-select') {
      if (saving) { render(); return; }
      if (saveError && !confirm('Your edits are unsaved. Export before switching. Continue?')) { render(); return; }
      g = clone(gatherings.find(x => x.id === e.target.value)); stale = false; saveError = ''; occasionFilter = ''; notice(''); render();
    }
    if (e.target.id === 'occasion-filter') { occasionFilter = e.target.value; render(); }
    if (e.target.id === 'alerts') {
      alertsEnabled = e.target.checked;
      if (alertsEnabled) {
        const Audio = window.AudioContext ?? window.webkitAudioContext; if (Audio) { audioContext ??= new Audio(); await audioContext.resume(); }
        if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
      }
    }
    if (e.target.id === 'wake') {
      if (e.target.checked) {
        if (!navigator.wakeLock) throw Error('Screen wake lock is unavailable. Adjust your device settings to keep the screen awake.');
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; const box = document.querySelector('#wake'); if (box) box.checked = false; });
      } else { await wakeLock?.release(); wakeLock = null; }
    }
  } catch (error) { notice(error.message, true); if (e.target.id === 'wake') e.target.checked = false; }
});
document.querySelector('#import-file').addEventListener('change', async e => {
  try { const file = e.target.files[0]; if (!file) return; if (file.size > MAX_IMPORT_BYTES) throw Error('Import is limited to 2 MB.'); openImportPreview(parseImport(await file.text())); }
  catch (error) { notice(error.message, true); } finally { e.target.value = ''; }
});
window.addEventListener('beforeunload', e => { if (saveError || dialog.open && ['dish', 'settings', 'entity', 'activity'].includes(modalKind)) { e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('focus', async () => {
  try { await refreshList(); const saved = gatherings.find(x => x.id === g?.id); if (saved && saved.revision !== g.revision) { stale = true; notice('A newer version was saved in another tab. Export your edits or reload.', true); render(); } } catch { /* Keep current state usable during storage failure. */ }
});
setInterval(tick, 1000);
try { await refreshList(); g = gatherings[0] ?? null; render(); }
catch (e) { notice(`Local storage could not open: ${e.message}. You can work in memory and export a backup.`, true); render(); }
setupPWA();
