export const MINUTE = 60000;
export function validZone(zone) {
  try { new Intl.DateTimeFormat('en', { timeZone: zone }).format(); return true; } catch { return false; }
}
export function localInput(timestamp, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(timestamp).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
// Local wall-clock values are resolved in the event zone, never the device zone.
// Reject missing/repeated DST times so a deadline never silently moves an hour.
export function parseLocal(value, zone) {
  if (!validZone(zone) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) throw Error('Enter a valid date, time and time zone.');
  const nominal = Date.parse(value + 'Z');
  if (!Number.isFinite(nominal)) throw Error('Invalid date/time.');
  const offsets = new Set();
  for (const delta of [-36, -12, 0, 12, 36]) {
    const t = nominal + delta * 3600000;
    offsets.add(Date.parse(localInput(t, zone) + 'Z') - t);
  }
  const matches = [...offsets].map(offset => nominal - offset).filter(t => localInput(t, zone) === value);
  if (matches.length !== 1) throw Error(matches.length ? 'This time occurs twice during the clock change. Choose a time outside the repeated hour.' : 'This time does not exist in this time zone.');
  return matches[0];
}
export function formatTime(t, zone) {
  return new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(t);
}
export function duration(minutes) {
  const m = Math.ceil(minutes);
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`;
}
