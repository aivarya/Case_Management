// Time helpers shared by the timer, the check scheduler and the weekly report.
// Dubai is UTC+4 all year (no daylight saving), so a fixed offset is safe.
const DUBAI_OFFSET_MS = 4 * 3600 * 1000;

// Pause reasons that count as "waiting" on the ticket. Break and Interrupted are
// pauses too, but they are not the ticket's fault, so the report keeps them apart.
const WAIT_REASONS = ['Waiting on user', 'Waiting on vendor', 'Waiting on parts', 'Waiting on approval'];
const PAUSE_REASONS = [...WAIT_REASONS, 'Interrupted', 'Break'];

const LAZY_RESOLUTIONS = ['done', 'completed', 'complete', 'fixed', 'ok', 'resolved', 'solved', 'closed'];

function dubaiParts(date = new Date()) {
  const d = new Date(date.getTime() + DUBAI_OFFSET_MS);
  return {
    date: d.toISOString().slice(0, 10),             // YYYY-MM-DD in Dubai
    minute: d.getUTCHours() * 60 + d.getUTCMinutes(), // minutes after Dubai midnight
    weekday: (d.getUTCDay() + 6) % 7,               // 0 = Mon ... 6 = Sun
    monthDay: d.getUTCDate(),
  };
}

// UTC instant for a Dubai calendar date plus minutes after midnight.
function dubaiInstant(dateStr, minute) {
  return new Date(Date.parse(dateStr + 'T00:00:00Z') - DUBAI_OFFSET_MS + minute * 60000);
}

function hm(minute) {
  const m = ((minute % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
}

// Returns an error message when a resolution is too thin to close a ticket, else ''.
function resolutionProblem(text) {
  const t = (text || '').trim().toLowerCase().replace(/[.!]+$/, '');
  if (!t) return 'Add a resolution before finishing: what was the cause and what did you do?';
  if (LAZY_RESOLUTIONS.includes(t)) return `"${text.trim()}" is not a resolution. Write the cause and the fix.`;
  if (t.length < 20) return 'Resolution too short. Write the cause and the fix (at least 20 characters).';
  return '';
}

// Seconds of WORK and WAIT for a list of entries, optionally clipped to [from, to).
function sumEntries(entries, from, to, now = new Date()) {
  const out = { workSec: 0, waitSec: 0, breakSec: 0, manualSec: 0 };
  for (const e of entries) {
    let a = new Date(e.startedAt).getTime();
    let b = e.endedAt ? new Date(e.endedAt).getTime() : now.getTime();
    if (from) a = Math.max(a, from.getTime());
    if (to) b = Math.min(b, to.getTime());
    if (b <= a) continue;
    const sec = Math.round((b - a) / 1000);
    if (e.kind === 'WORK') {
      out.workSec += sec;
      if (e.manual) out.manualSec += sec;
    } else if (WAIT_REASONS.includes(e.reason)) out.waitSec += sec;
    else out.breakSec += sec;
  }
  return out;
}

// Timer state of one ticket from its entries.
function timerState(entries) {
  const open = entries.find(e => !e.endedAt);
  const sums = sumEntries(entries);
  let state = 'IDLE';
  if (open && open.kind === 'WORK') state = 'RUNNING';
  else if (open) state = 'PAUSED';
  else if (entries.length) state = 'STOPPED';
  return {
    state,
    reason: open && open.kind === 'WAIT' ? open.reason : null,
    since: open ? open.startedAt : null,
    userId: open ? open.userId : null,
    ...sums,
  };
}

module.exports = { WAIT_REASONS, PAUSE_REASONS, dubaiParts, dubaiInstant, hm, resolutionProblem, sumEntries, timerState };
