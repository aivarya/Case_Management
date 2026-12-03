import { useState, useEffect } from 'react';
import { api } from '../api';
import { DAYS, hm, toMin, fmtDur } from '../worktime';

const SLAS = [30, 60, 120, 180, 240, 480];
const BLANK = { name: '', kind: 'GENERIC', freq: 'DAYS', days: [0, 1, 2, 3, 4, 5, 6], monthDay: 1, timeMin: 420, slaMin: 180, assigneeId: '', escalate: true, active: true };

function preview(f) {
  const d = [...f.days].sort();
  let when;
  if (f.freq === 'MONTHLY') when = `on day ${f.monthDay} of every month`;
  else if (d.length === 7) when = 'every day';
  else if (d.join() === '0,1,2,3,4') when = 'Monday to Friday';
  else if (!d.length) return 'Pick at least one day.';
  else when = 'every ' + d.map(x => DAYS[x]).join(', ');
  return `A ticket is raised ${when} at ${hm(f.timeMin)} (Dubai) and is due by ${hm(f.timeMin + f.slaMin)}.`;
}

// Admin: recurring checks that raise a ticket on a schedule.
export default function ChecksSchedule() {
  const [checks, setChecks] = useState([]);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(null); // null = closed; { id? ...fields }
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = () => api.getChecks().then(setChecks).catch(e => setError(e.message));
  useEffect(() => { load(); api.getUsers().then(setUsers).catch(() => {}); }, []);

  const set = patch => setForm(f => ({ ...f, ...patch }));
  const toggleDay = i => set({ days: form.days.includes(i) ? form.days.filter(x => x !== i) : [...form.days, i] });

  async function save() {
    setSaving(true); setError('');
    try {
      const body = { ...form, assigneeId: form.assigneeId || null };
      if (form.id) await api.updateCheck(form.id, body); else await api.createCheck(body);
      setForm(null); load();
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  async function toggleActive(c) {
    try { await api.updateCheck(c.id, { ...c, active: !c.active }); load(); } catch (e) { setError(e.message); }
  }

  async function remove(c) {
    if (!window.confirm(`Delete "${c.name}"? Tickets it already raised are kept.`)) return;
    try { await api.deleteCheck(c.id); setForm(null); load(); } catch (e) { setError(e.message); }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Recurring checks</h1>
        {!form && <button className="btn btn-primary" onClick={() => { setError(''); setForm({ ...BLANK }); }}>+ New check</button>}
      </div>

      {error && !form && <p className="error-text">{error}</p>}

      {form && (
        <div className="admin-section sc-form">
          <h3>{form.id ? 'Edit check' : 'New check'}</h3>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Name</label>
              <input className="input" value={form.name} onChange={e => set({ name: e.target.value })} placeholder="e.g. Daily check: Weighing scales" autoFocus />
            </div>
            <div className="form-group">
              <label className="form-label">Form</label>
              <select className="select" value={form.kind} onChange={e => set({ kind: e.target.value })}>
                <option value="GENERIC">Simple: write what was found</option>
                <option value="SCALES">Weighing scales: offline count, recipes, Arabic</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Repeat</label>
            <div className="chip-row">
              <button type="button" className={`chip${form.freq === 'DAYS' ? ' chip-on' : ''}`} onClick={() => set({ freq: 'DAYS' })}>On chosen days</button>
              <button type="button" className={`chip${form.freq === 'MONTHLY' ? ' chip-on' : ''}`} onClick={() => set({ freq: 'MONTHLY' })}>Monthly</button>
            </div>
          </div>

          {form.freq === 'DAYS' ? (
            <div className="form-group">
              <label className="form-label">Days</label>
              <div className="chip-row">
                {DAYS.map((d, i) => (
                  <button type="button" key={d} className={`chip day-chip${form.days.includes(i) ? ' chip-on' : ''}`} onClick={() => toggleDay(i)}>{d}</button>
                ))}
                <span className="sc-sep" />
                <button type="button" className="chip chip-ghost" onClick={() => set({ days: [0, 1, 2, 3, 4, 5, 6] })}>Every day</button>
                <button type="button" className="chip chip-ghost" onClick={() => set({ days: [0, 1, 2, 3, 4] })}>Mon to Fri</button>
                <button type="button" className="chip chip-ghost" onClick={() => set({ days: [] })}>Clear</button>
              </div>
            </div>
          ) : (
            <div className="form-group" style={{ maxWidth: 200 }}>
              <label className="form-label">Day of the month</label>
              <select className="select" value={form.monthDay} onChange={e => set({ monthDay: Number(e.target.value) })}>
                {Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
              </select>
            </div>
          )}

          <div className="form-row">
            <div className="form-group" style={{ maxWidth: 160 }}>
              <label className="form-label">Time (Dubai)</label>
              <input type="time" className="input" value={hm(form.timeMin)} onChange={e => e.target.value && set({ timeMin: toMin(e.target.value) })} />
            </div>
            <div className="form-group">
              <label className="form-label">Must be done within</label>
              <div className="chip-row">
                {SLAS.map(m => (
                  <button type="button" key={m} className={`chip${form.slaMin === m ? ' chip-on' : ''}`} onClick={() => set({ slaMin: m })}>{m < 60 ? `${m}m` : `${m / 60}h`}</button>
                ))}
              </div>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Assign to</label>
              <select className="select" value={form.assigneeId || ''} onChange={e => set({ assigneeId: e.target.value })}>
                <option value="">Any agent (whoever starts it)</option>
                {users.filter(u => !u.disabled).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div className="form-group sc-checks">
              <label><input type="checkbox" checked={form.escalate} onChange={e => set({ escalate: e.target.checked })} /> Show as overdue to admin when missed</label>
              <label><input type="checkbox" checked={form.active} onChange={e => set({ active: e.target.checked })} /> Active</label>
            </div>
          </div>

          <div className="sc-preview">{preview(form)}{form.id ? ' Changes apply from the next ticket.' : ' The first ticket comes at the next matching time.'}</div>

          {error && <p className="error-text">{error}</p>}
          <div className="modal-actions">
            <button className="btn btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving...' : 'Save'}</button>
            <button className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            {form.id && <button className="btn btn-danger" style={{ marginLeft: 'auto' }} onClick={() => remove(form)}>Delete</button>}
          </div>
        </div>
      )}

      <div className="list-table-wrapper">
        <table className="data-table">
          <thead><tr><th>Check</th><th>Schedule</th><th>Assigned</th><th>Form</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {checks.length === 0 && <tr><td colSpan={6} className="text-muted">No recurring checks yet.</td></tr>}
            {checks.map(c => (
              <tr key={c.id} className={c.active ? '' : 'sc-paused'}>
                <td><strong>{c.name}</strong></td>
                <td>{c.summary}</td>
                <td>{c.assignee?.name || 'Any agent'}</td>
                <td>{c.kind === 'SCALES' ? 'Scales' : 'Simple'}</td>
                <td><button className={`chip${c.active ? ' chip-on' : ''}`} onClick={() => toggleActive(c)}>{c.active ? 'Active' : 'Paused'}</button></td>
                <td><button className="btn btn-ghost btn-sm" onClick={() => { setError(''); setForm({ ...c, assigneeId: c.assigneeId || '' }); }}>Edit</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
