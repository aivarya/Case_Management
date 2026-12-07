import React, { useEffect, useState } from 'react';
import { api } from '../api';

const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' }) : '');
const fmtTime = d => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' });

// Admin Panel section: who owns each department in Plan A and Plan B, which plan is active,
// and the switch controls. Open tickets never move; only new tickets follow the active plan.
export default function RotationPanel() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState('');

  useEffect(() => { load(); }, []);

  async function load() {
    try { apply(await api.getRotation()); } catch (err) { setError(err.message); }
  }
  function apply(d) { setData(d); setDays(d.switchDays.join(', ')); setError(''); }

  async function run(fn, confirmText) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    try { apply(await fn()); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  if (!data) return <div className="admin-section"><h2>Department Rotation</h2>{error ? <p className="error-text">{error}</p> : <div className="loading">Loading...</div>}</div>;

  const nameOf = id => data.agents.find(a => a.id === id)?.name || 'Nobody';
  const other = data.activePlan === 'A' ? 'B' : 'A';
  const parsedDays = days.split(/[,\s]+/).filter(Boolean).map(Number);
  const daysChanged = parsedDays.join(',') !== data.switchDays.join(',');

  return (
    <div className="admin-section" style={{ gridColumn: '1 / -1' }}>
      <h2>Department Rotation</h2>

      <div className="rotation-banner" style={{ padding: '0.75rem 1rem', borderRadius: 8, background: 'var(--surface-2, #eef3ee)', marginBottom: '1rem' }}>
        <strong>Plan {data.activePlan} is active.</strong>{' '}
        {data.paused ? 'Rotation is paused: plans will not switch until you resume.'
          : data.skipNext ? `The switch on ${fmtDate(data.nextSwitch)} will be skipped.`
          : `Next switch to Plan ${other} on ${fmtDate(data.nextSwitch)}.`}
        <div style={{ fontSize: '0.85rem', marginTop: '0.25rem', opacity: 0.8 }}>
          New tickets with a department and no assignee go to the owner below. ERP and E-Com tickets stay with their own agents. Open tickets keep their agent when plans switch.
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', marginBottom: '1rem' }}>
        <button className="btn btn-primary btn-sm" disabled={busy}
          onClick={() => run(api.switchRotation, `Switch to Plan ${other} now? New tickets will follow Plan ${other}. Open tickets stay with their current agent.`)}>
          Switch to Plan {other} now
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy || data.paused} onClick={() => run(() => api.skipRotation(!data.skipNext))}>
          {data.skipNext ? 'Cancel skip' : 'Skip next switch'}
        </button>
        <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => api.pauseRotation(!data.paused))}>
          {data.paused ? 'Resume rotation' : 'Pause rotation'}
        </button>
        <span style={{ marginLeft: '1rem' }}>Switch on days</span>
        <input className="input" style={{ width: 110 }} value={days} onChange={e => setDays(e.target.value)} placeholder="1, 15" title="Days of the month, 1 to 28, at 00:00 Dubai time" />
        <button className="btn btn-ghost btn-sm" disabled={busy || !daysChanged} onClick={() => run(() => api.setRotationDays(parsedDays))}>Save days</button>
      </div>
      {error && <p className="error-text">{error}</p>}

      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        {['A', 'B'].map(p => (
          <div key={p} style={{ fontSize: '0.9rem' }}>
            <strong>Plan {p}{p === data.activePlan ? ' (active)' : ''}:</strong>{' '}
            {data.split[p].filter(s => s.userId || s.departments).map(s => (
              <span key={s.name} style={{ marginRight: '0.75rem' }}>
                {s.name} {s.departments} dept{s.departments === 1 ? '' : 's'}, {s.users} users{s.pct !== null ? ` (${s.pct}%)` : ''}
              </span>
            ))}
          </div>
        ))}
      </div>

      <table className="data-table">
        <thead>
          <tr><th>Code</th><th>Department</th><th>Users</th><th>Plan A</th><th>Plan B</th><th>Type</th><th>Owner now</th></tr>
        </thead>
        <tbody>
          {data.departments.map(d => {
            const fixed = d.planAId && d.planAId === d.planBId;
            const now = data.activePlan === 'A' ? d.planAId : d.planBId;
            const pick = key => (
              <select className="select" value={d[key] || ''} disabled={busy}
                onChange={e => run(() => api.updateRotationDept(d.id, { [key]: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">Nobody</option>
                {data.agents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            );
            return (
              <tr key={d.id}>
                <td>{d.code}</td>
                <td>{d.name}</td>
                <td>
                  <input key={d.userCount} type="number" min="0" className="input" style={{ width: 70 }} defaultValue={d.userCount} disabled={busy}
                    onBlur={e => { const n = Number(e.target.value); if (n !== d.userCount) run(() => api.updateRotationDept(d.id, { userCount: n })); }} />
                </td>
                <td>{pick('planAId')}</td>
                <td>{pick('planBId')}</td>
                <td>{!d.planAId && !d.planBId ? 'Unassigned' : fixed ? 'Fixed' : 'Rotates'}</td>
                <td><strong>{nameOf(now)}</strong></td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3 style={{ marginTop: '1.5rem' }}>History</h3>
      {data.history.length === 0 ? <p style={{ opacity: 0.7 }}>No switches or changes yet.</p> : (
        <table className="data-table">
          <thead><tr><th>When (Dubai)</th><th>What</th><th>By</th></tr></thead>
          <tbody>
            {data.history.map(h => (
              <tr key={h.id}>
                <td>{fmtTime(h.createdAt)}</td>
                <td>{h.action === 'SWITCH' ? `Plan ${h.fromPlan} to Plan ${h.toPlan}. ` : ''}{h.note}</td>
                <td>{h.performedBy?.name || 'Schedule'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
