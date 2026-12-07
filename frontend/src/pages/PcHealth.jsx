import { useState, useEffect } from 'react';
import { api } from '../api';

// PC Health (admin only). Each enrolled PC reports itself once a day. The admin sees what is
// flagged, raises a ticket with a comment and an assignee, and is told when a closed ticket's
// problem is still there on the PC's next report (a "gap").

const COLOR = { OK: '#16a34a', WARN: '#d97706', FAIL: '#dc2626', SILENT: '#6b7280' };
const checkKey = c => `${c.area} / ${c.check}`;

function when(d) {
  if (!d) return 'never';
  const days = Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
  const t = new Date(d).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  return days >= 1 ? `${t} (${days}d ago)` : t;
}

function Badge({ status }) {
  return (
    <span className="role-badge" style={{ background: COLOR[status] || '#6b7280', color: '#fff' }}>{status}</span>
  );
}

function Count({ n, status }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 10px', borderRadius: 999, fontSize: '0.8rem',
      fontWeight: 600, background: n ? COLOR[status] : '#e5e7eb', color: n ? '#fff' : '#6b7280' }}>
      {n} {status}
    </span>
  );
}

// Same wording as the backend title: topics joined with "and", first letter capitalised.
const autoTitle = (pc, checks) => {
  const t = [...new Set(checks.map(c => c.topic || c.check))];
  const s = t.length <= 1 ? t.join('') : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`;
  return `[PC Health] ${pc.name} · ${s.charAt(0).toUpperCase()}${s.slice(1)}`;
};

function TicketDialog({ pc, checks, assignees, onClose, onDone }) {
  const [assignedToId, setAssignee] = useState('');
  const [comment, setComment] = useState('');
  const [title, setTitle] = useState(() => autoTitle(pc, checks));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fails = checks.filter(c => c.status === 'FAIL').length;

  async function submit(e) {
    e.preventDefault();
    if (!assignedToId) return setError('Pick who it goes to');
    if (!title.trim()) return setError('The ticket needs a title');
    setSaving(true); setError('');
    try {
      await api.createPcTicket(pc.id, { checks: checks.map(checkKey), assignedToId, comment, title: title.trim() });
      onDone();
    } catch (err) { setError(err.message); setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-sm" style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <h2>Assign: {pc.name}</h2>
          <button className="btn btn-ghost modal-close" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={submit} style={{ padding: '1.5rem' }}>
          <p style={{ marginTop: 0 }}>
            <strong>One ticket for {checks.length} issue{checks.length > 1 ? 's' : ''}</strong>
            {checks.length > 1 && <span style={{ color: '#6b7280' }}> ({fails} fail, {checks.length - fails} warn)</span>}
          </p>
          <ol style={{ paddingLeft: '1.25rem', maxHeight: 220, overflow: 'auto', fontSize: '0.9rem' }}>
            {checks.map(c => (
              <li key={checkKey(c)} style={{ marginBottom: '0.4rem' }}>
                <Badge status={c.status} /> <strong>{c.area} · {c.short || c.check}</strong>
                <div style={{ color: '#6b7280' }}>{c.summary || c.detail}</div>
              </li>
            ))}
          </ol>
          <div className="form-group">
            <label className="form-label">Ticket title</label>
            <input className="input" value={title} onChange={e => setTitle(e.target.value)} maxLength={200} />
          </div>
          <p style={{ color: '#6b7280', fontSize: '0.85rem', marginTop: 0 }}>
            Section Endpoint Support, channel PC Health. The ticket lists each issue with what to do and how to re-check.
          </p>
          <div className="form-group">
            <label className="form-label">Assign to</label>
            <select className="select" value={assignedToId} onChange={e => setAssignee(e.target.value)} autoFocus>
              <option value="">Choose...</option>
              {assignees.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Comment for the agent</label>
            <textarea className="input" rows={4} value={comment} onChange={e => setComment(e.target.value)}
              placeholder="What you want done, any deadline" />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Creating...' : 'Create ticket'}</button>
            <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function GapDialog({ ticket, onClose, onDone }) {
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function act(action) {
    if (action === 'dismiss' && !comment.trim()) return setError('Say why the gap is accepted');
    setSaving(true); setError('');
    try { await api.resolvePcGap(ticket.id, { action, comment }); onDone(); }
    catch (err) { setError(err.message); setSaving(false); }
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-sm">
        <div className="modal-header">
          <h2>Gap on ticket #{ticket.id}</h2>
          <button className="btn btn-ghost modal-close" onClick={onClose}>✕</button>
        </div>
        <div style={{ padding: '1.5rem' }}>
          <p style={{ marginTop: 0 }}><strong>{ticket.title}</strong></p>
          <p>Closed by {ticket.assignedTo?.name || 'the agent'}, but the PC still reports:</p>
          <p style={{ color: COLOR.FAIL }}>{ticket.pcVerifyNote}</p>
          <div className="form-group">
            <label className="form-label">Comment</label>
            <textarea className="input" rows={3} value={comment} onChange={e => setComment(e.target.value)}
              placeholder="Goes on the ticket. Needed to accept the gap." />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button className="btn btn-primary" disabled={saving} onClick={() => act('reopen')}>Reopen ticket</button>
            <button className="btn btn-ghost" disabled={saving} onClick={() => act('dismiss')}>Accept and clear flag</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PcDetail({ id, assignees, departments, onClose, onChanged }) {
  const [pc, setPc] = useState(null);
  const [report, setReport] = useState(0);
  const [raise, setRaise] = useState(null);
  const [gap, setGap] = useState(null);
  const [picked, setPicked] = useState(new Set());
  const [tab, setTab] = useState('attention');
  const [details, setDetails] = useState(false);

  const load = () => api.getPc(id).then(setPc);
  useEffect(() => { load(); }, [id]);
  if (!pc) return null;

  const r = pc.reports[report];
  const openFor = new Map();
  pc.tickets.filter(t => t.status !== 'DONE')
    .forEach(t => (t.pcCheck || '').split('\n').filter(Boolean).forEach(k => openFor.set(k, t)));
  // Only the latest report's flagged checks without an open ticket can be selected.
  // Report-only checks (BitLocker) are shown but never assigned.
  const selectable = report === 0 && r ? r.checks.filter(c => c.status !== 'OK' && !c.reportOnly && !openFor.has(checkKey(c))) : [];
  const n = s => (r ? r.checks.filter(c => c.status === s).length : 0);
  const order = { FAIL: 0, WARN: 1, OK: 2 };
  const rows = !r ? [] : (tab === 'attention' ? r.checks.filter(c => c.status !== 'OK') : r.checks)
    .slice().sort((a, b) => order[a.status] - order[b.status]);
  const allPicked = selectable.length > 0 && selectable.every(c => picked.has(checkKey(c)));
  const toggle = k => setPicked(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(selectable.map(checkKey)));
  const chosen = selectable.filter(c => picked.has(checkKey(c)));
  const refresh = () => { setRaise(null); setGap(null); setPicked(new Set()); load(); onChanged(); };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 1000, width: '95%' }}>
        <div className="modal-header" style={{ flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h2 style={{ margin: 0 }}>{pc.name} {pc.silent && <Badge status="SILENT" />}</h2>
            <div style={{ color: '#6b7280', fontSize: '0.85rem' }}>
              {[pc.model, pc.windows, pc.signedIn && `signed in: ${pc.signedIn}`].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginLeft: 'auto' }}>
            {r && <><Count n={n('FAIL')} status="FAIL" /><Count n={n('WARN')} status="WARN" /><Count n={n('OK')} status="OK" /></>}
            {pc.reports.length > 0 && (
              <select className="select" style={{ width: 'auto' }} value={report}
                onChange={e => { setReport(Number(e.target.value)); setPicked(new Set()); }}>
                {pc.reports.map((x, i) => <option key={x.id} value={i}>{i === 0 ? 'Latest: ' : ''}{when(x.receivedAt)} ({x.result})</option>)}
              </select>
            )}
            <button className="btn btn-ghost modal-close" onClick={onClose}>✕</button>
          </div>
        </div>
        <div style={{ padding: '1rem 1.5rem 1.5rem', maxHeight: '75vh', overflow: 'auto' }}>
          <div style={{ marginBottom: '0.75rem' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetails(d => !d)}>
              Device details {details ? '▴' : '▾'}
            </button>
            {details && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '0.5rem 1.5rem',
                padding: '0.75rem 1rem', marginTop: '0.5rem', background: '#f9fafb', borderRadius: 8, fontSize: '0.85rem' }}>
                <div><span style={{ color: '#6b7280' }}>Model</span><br />{pc.model || '?'}</div>
                <div><span style={{ color: '#6b7280' }}>Serial</span><br />{pc.serial || '?'}</div>
                <div><span style={{ color: '#6b7280' }}>Windows</span><br />{pc.windows || '?'}</div>
                <div><span style={{ color: '#6b7280' }}>IP</span><br />{pc.ip || '?'}</div>
                <div><span style={{ color: '#6b7280' }}>Signed in</span><br />{pc.signedIn || '?'}</div>
                <div><span style={{ color: '#6b7280' }}>Enrolled</span><br />{when(pc.enrolledAt)} by {pc.enrolledBy || '?'}</div>
                {r && <div><span style={{ color: '#6b7280' }}>This report</span><br />proof code {r.proof} · script {r.version}</div>}
                <div><span style={{ color: '#6b7280' }}>Department</span><br />
                  <select className="select" style={{ width: 'auto' }} value={pc.departmentId || ''}
                    onChange={e => api.updatePc(pc.id, { departmentId: e.target.value || null }).then(refresh)}>
                    <option value="">None</option>
                    {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
                <div style={{ alignSelf: 'end' }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => {
                    if (window.confirm(pc.active ? 'Retire this PC? Its key stops working and it leaves the Silent list.' : 'Make this PC active again?'))
                      api.updatePc(pc.id, { active: !pc.active }).then(refresh);
                  }}>{pc.active ? 'Retire PC' : 'Reactivate'}</button>
                </div>
              </div>
            )}
          </div>

          {r && (
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
              {[['attention', `Needs attention (${n('FAIL') + n('WARN')})`], ['all', `All checks (${r.checks.length})`]].map(([k, l]) => (
                <button key={k} className={`btn btn-sm ${tab === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(k)}>{l}</button>
              ))}
              {selectable.length > 0 && (
                <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} disabled={!chosen.length} onClick={() => setRaise(chosen)}>
                  Assign selected ({chosen.length})
                </button>
              )}
            </div>
          )}
          {report > 0 && <p style={{ color: '#6b7280', fontSize: '0.85rem', marginTop: 0 }}>Older report: view only. Assign from the latest report.</p>}
          {!r ? <p>No report yet.</p> : rows.length === 0 ? <p>All checks OK on this report.</p> : (
            <table className="data-table">
              <thead><tr>
                <th style={{ width: 28 }}>
                  {selectable.length > 0 && <input type="checkbox" title="Select all that can be assigned" checked={allPicked} onChange={toggleAll} />}
                </th>
                <th style={{ width: 70 }}></th><th style={{ width: 100 }}>Area</th><th>Finding</th><th style={{ width: 150 }}></th>
              </tr></thead>
              <tbody>
                {rows.map(c => {
                  const t = openFor.get(checkKey(c));
                  const canPick = selectable.includes(c);
                  return (
                    <tr key={checkKey(c)} style={picked.has(checkKey(c)) && canPick ? { background: '#eff6ff' } : undefined}>
                      <td>{canPick && <input type="checkbox" checked={picked.has(checkKey(c))} onChange={() => toggle(checkKey(c))} />}</td>
                      <td><Badge status={c.status} /></td>
                      <td>{c.area}</td>
                      <td title={c.detail}>
                        <div style={{ fontWeight: c.status === 'OK' ? 400 : 600 }}>{c.short || c.check}</div>
                        {c.status !== 'OK' && <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>{c.summary || c.detail}</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {t ? <span style={{ fontSize: '0.85rem' }}>#{t.id} · {t.assignedTo?.name || 'unassigned'}</span>
                          : c.reportOnly && c.status !== 'OK' ? <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>Report only</span>
                          : canPick && <button className="btn btn-ghost btn-sm" onClick={() => setRaise([c])}>Assign</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {pc.tickets.length > 0 && (<>
            <h3>Tickets</h3>
            <table className="data-table">
              <thead><tr><th>#</th><th>Check</th><th>Agent</th><th>Status</th><th>PC check after close</th></tr></thead>
              <tbody>
                {pc.tickets.map(t => (
                  <tr key={t.id}>
                    <td>{t.id}</td>
                    <td style={{ fontSize: '0.85rem' }}>{(t.pcCheck || '').split('\n').map(k => <div key={k}>{k}</div>)}</td>
                    <td>{t.assignedTo?.name || '-'}</td>
                    <td>{t.status}</td>
                    <td>
                      {t.pcVerify === 'GAP' ? <button className="btn btn-danger btn-sm" onClick={() => setGap(t)}>GAP: review</button>
                        : t.pcVerify === 'OK' ? <span style={{ color: COLOR.OK }}>Confirmed fixed {when(t.pcVerifyAt)}</span>
                        : t.pcVerify === 'PENDING' ? 'Waiting for next report'
                        : t.pcVerify === 'DISMISSED' ? 'Gap accepted by admin' : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>)}
        </div>
      </div>
      {raise && <TicketDialog pc={pc} checks={raise} assignees={assignees} onClose={() => setRaise(null)} onDone={refresh} />}
      {gap && <GapDialog ticket={gap} onClose={() => setGap(null)} onDone={refresh} />}
    </div>
  );
}

export default function PcHealth() {
  const [pcs, setPcs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [assignees, setAssignees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [filter, setFilter] = useState('attention');
  // "View PC Health report" on a ticket links here with ?pc=<id>.
  const [open, setOpen] = useState(() => Number(new URLSearchParams(window.location.search).get('pc')) || null);

  const load = () => api.getPcs().then(setPcs).finally(() => setLoading(false));
  useEffect(() => {
    load();
    api.getPcAssignees().then(setAssignees);
    api.getDepartments().then(setDepartments).catch(() => {});
  }, []);

  const active = pcs.filter(p => p.active);
  const status = p => (p.silent ? 'SILENT' : p.lastResult || 'SILENT');
  const attention = p => p.silent || p.gaps > 0 || (p.lastResult && p.lastResult !== 'OK');
  const shown = (filter === 'all' ? pcs : filter === 'retired' ? pcs.filter(p => !p.active) : active.filter(attention))
    .sort((a, b) => (b.gaps - a.gaps) || (Number(b.silent) - Number(a.silent)) || (b.lastFails - a.lastFails) || (b.lastWarns - a.lastWarns));
  const count = s => active.filter(p => status(p) === s).length;
  const gaps = active.reduce((n, p) => n + p.gaps, 0);

  return (
    <div className="page">
      <div className="page-header">
        <h1>PC Health</h1>
      </div>
      <p style={{ color: '#6b7280', marginTop: 0 }}>
        Each PC reports itself once a day. Silent means no report for 3 days. A gap means an agent closed
        a ticket but the PC's next report still shows the problem.
      </p>
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '1rem 0', fontSize: '1.05rem' }}>
        <span>{active.length} PCs</span>
        <span style={{ color: COLOR.OK }}>{count('OK')} OK</span>
        <span style={{ color: COLOR.WARN }}>{count('WARN')} warn</span>
        <span style={{ color: COLOR.FAIL }}>{count('FAIL')} fail</span>
        <span style={{ color: COLOR.SILENT }}>{count('SILENT')} silent</span>
        <span style={{ color: COLOR.FAIL, fontWeight: gaps ? 700 : 400 }}>{gaps} gaps</span>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        {[['attention', 'Needs attention'], ['all', 'All PCs'], ['retired', 'Retired']].map(([k, label]) => (
          <button key={k} className={`btn btn-sm ${filter === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>

      {loading ? <div className="loading">Loading...</div> : shown.length === 0 ? (
        <p>{filter === 'attention' ? 'Nothing needs attention.' : 'No PCs here yet.'}</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr><th>PC</th><th>Department</th><th>Result</th><th>Problems</th><th>Last report</th><th>Signed in</th><th>Tickets</th></tr>
          </thead>
          <tbody>
            {shown.map(p => {
              const flagged = p.checks.filter(c => c.status !== 'OK');
              return (
                <tr key={p.id} style={{ cursor: 'pointer', opacity: p.active ? 1 : 0.5 }} onClick={() => setOpen(p.id)}>
                  <td><strong>{p.name}</strong><br /><span style={{ fontSize: '0.8rem', color: '#6b7280' }}>{p.serial}</span></td>
                  <td>{p.department?.name || '-'}</td>
                  <td><Badge status={status(p)} /></td>
                  <td style={{ fontSize: '0.85rem' }}>{flagged.slice(0, 3).map(c => c.short || c.check).join(', ')}{flagged.length > 3 ? ` +${flagged.length - 3}` : ''}</td>
                  <td>{when(p.lastReportAt)}</td>
                  <td style={{ fontSize: '0.85rem' }}>{p.signedIn || '-'}</td>
                  <td>
                    {p.gaps > 0 && <span style={{ color: COLOR.FAIL, fontWeight: 700 }}>{p.gaps} gap{p.gaps > 1 ? 's' : ''} </span>}
                    {p.tickets.filter(t => t.status !== 'DONE').length || ''}
                    {p.tickets.filter(t => t.status !== 'DONE').length ? ' open' : ''}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {open && <PcDetail id={open} assignees={assignees} departments={departments}
        onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}
