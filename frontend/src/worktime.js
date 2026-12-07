// Shared labels and formatters for the timer, My day, Time report and checks.
export const CHANNELS = [
  { value: 'CALL', label: 'Call' },
  { value: 'WALK_IN', label: 'Walk-in' },
  { value: 'WHATSAPP', label: 'WhatsApp' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'SELF', label: 'Self' },
];
export const channelLabel = v =>
  v === 'SCHEDULED' ? 'Scheduled' : v === 'PORTAL' ? 'Portal' : v === 'PC_HEALTH' ? 'PC Health' : (CHANNELS.find(c => c.value === v)?.label || '');

export const WAIT_REASONS = ['Waiting on user', 'Waiting on vendor', 'Waiting on parts', 'Waiting on approval'];
export const PAUSE_REASONS = [...WAIT_REASONS, 'Interrupted', 'Break'];

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// 3725 -> "1h 02m", 300 -> "5m", 0 -> "0m"
export function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

// 3725 -> "01:02:05" for a running clock
export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const p = n => String(n).padStart(2, '0');
  return `${p(Math.floor(sec / 3600))}:${p(Math.floor((sec % 3600) / 60))}:${p(sec % 60)}`;
}

// 420 -> "07:00"
export const hm = min => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
export const toMin = s => { const [h, m] = (s || '').split(':').map(Number); return h * 60 + (m || 0); };

// Times are shown in Dubai time whatever the browser's zone.
export function dubaiTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
}
export function dubaiDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Dubai', day: 'numeric', month: 'short' });
}
