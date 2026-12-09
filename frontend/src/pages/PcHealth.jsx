import { useState, useEffect } from 'react';
import { api } from '../api';
import { deptLabel } from '../dept';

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

// Priority set by the server: 1 critical (exposed now), 2 high, 3 medium (licensing, backup), 4 low (housekeeping).
// Solid fills for the two levels that need action first, soft tints for the rest.
const PRI_STYLE = {
  1: { background: '#7f1d1d', color: '#fff', border: '1px solid #7f1d1d' },
  2: { background: '#ea580c', color: '#fff', border: '1px solid #ea580c' },
  3: { background: '#dbeafe', color: '#1e40af', border: '1px solid #93c5fd' },
  4: { background: '#f3f4f6', color: '#4b5563', border: '1px solid #d1d5db' },
};
const PRI_TITLE = { 1: 'Critical: the PC is exposed now', 2: 'High', 3: 'Medium: licensing or backup', 4: 'Low: housekeeping' };
function Pri({ p }) {
  if (!p) return null;
  return (
    <span title={PRI_TITLE[p]} style={{ display: 'inline-block', minWidth: 26, textAlign: 'center', padding: '1px 6px', borderRadius: 4,
      fontSize: '0.75rem', fontWeight: 700, ...PRI_STYLE[p] }}>P{p}</span>
  );
}
// Highest (lowest number) priority among a PC's flagged, not excluded checks; 9 when there is none.
const topPri = checks => Math.min(9, ...checks.filter(c => c.status !== 'OK' && !c.excluded).map(c => c.priority || 9));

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

// Accept a flagged check on this PC (for example an IT admin who is a local admin).
// Takes one or more checks; one reason and mode apply to all of them.
function ExcludeDialog({ pc, checks, onClose, onDone }) {
  const [reason, setReason] = useState('');
  const [mode, setMode] = useState('CHANGE');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [left, setLeft] = useState(checks);

  async function submit(e) {
    e.preventDefault();
    if (!reason.trim()) return setError('Say why this is excluded');
    setSaving(true); setError('');
    const failed = [];
    for (const c of left) {
      try { await api.excludePcCheck(pc.id, { check: checkKey(c), mode, reason: reason.trim() }); }
      catch (err) { failed.push([c, err.message]); }
    }
    if (!failed.length) return onDone();
    // Keep only the ones that did not save, so a retry does not repeat the rest.
    setLeft(failed.map(([c]) => c));
    setError(`${failed.length} of ${left.length} not excluded: ${failed.map(([c, m]) => `${c.short || c.check} (${m})`).join('; ')}`);
    setSaving(false);
  }

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-sm">
        <div className="modal-header">
          <h2>Exclude {left.length > 1 ? `${left.length} checks ` : ''}on {pc.name}</h2>
          <button className="btn btn-ghost modal-close" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={submit} style={{ padding: '1.5rem' }}>
          {left.length === 1 ? (<>
            <p style={{ marginTop: 0 }}><Badge status={left[0].status} /> <strong>{left[0].area} · {left[0].short || left[0].check}</strong></p>
            <p style={{ color: '#6b7280', marginTop: 0 }}>{left[0].summary || left[0].detail}</p>
          </>) : (
            <ul style={{ marginTop: 0, paddingLeft: '1.1rem' }}>
              {left.map(c => (
                <li key={checkKey(c)} style={{ marginBottom: '0.3rem' }}>
                  <Badge status={c.status} /> <strong>{c.area} · {c.short || c.check}</strong>
                  <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>{c.summary || c.detail}</div>
                </li>
              ))}
            </ul>
          )}
          <p style={{ fontSize: '0.85rem', color: '#6b7280' }}>
            Excluded checks stop counting as FAIL or WARN on this PC, leave Needs attention and never raise a gap.
            Other PCs are not affected.
          </p>
          <div className="form-group">
            <label className="form-label">Keep excluded</label>
            <label style={{ display: 'block', marginBottom: '0.4rem' }}>
              <input type="radio" checked={mode === 'CHANGE'} onChange={() => setMode('CHANGE')} />{' '}
              <strong>Until the finding changes</strong>
              <div style={{ fontSize: '0.82rem', color: '#6b7280', marginLeft: '1.4rem' }}>
                Comes back if the PC reports something different, for example another remote tool or another local admin.
              </div>
            </label>
            <label style={{ display: 'block' }}>
              <input type="radio" checked={mode === 'ALWAYS'} onChange={() => setMode('ALWAYS')} />{' '}
              <strong>Always</strong>
              <div style={{ fontSize: '0.82rem', color: '#6b7280', marginLeft: '1.4rem' }}>
                Ignored whatever the detail says, until you remove the exclusion.
              </div>
            </label>
          </div>
          <div className="form-group">
            <label className="form-label">Reason</label>
            <textarea className="input" rows={3} value={reason} onChange={e => setReason(e.target.value)} autoFocus
              placeholder="For example: IT admin PC, TeamViewer is approved for support" />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Exclude'}</button>
            <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function PcDetail({ id, assignees, departments, onClose, onChanged }) {
  const [pc, setPc] = useState(null);
  const [report, setReport] = useState(0);
  const [raise, setRaise] = useState(null);
  const [gap, setGap] = useState(null);
  const [exclude, setExclude] = useState(null);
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
  // Excluded checks are accepted by the admin: not counted, not assignable.
  // Any flagged, not yet excluded check on the latest report can be ticked and excluded;
  // Assign selected only takes the assignable ones among them.
  const excludable = report === 0 && r ? r.checks.filter(c => c.status !== 'OK' && !c.excluded) : [];
  const selectable = excludable.filter(c => !c.reportOnly && !openFor.has(checkKey(c)));
  const n = s => (r ? r.checks.filter(c => c.status === s && !c.excluded).length : 0);
  const order = { FAIL: 0, WARN: 1, OK: 2 };
  const rows = !r ? [] : (tab === 'attention' ? r.checks.filter(c => c.status !== 'OK' && !c.excluded) : r.checks)
    .slice().sort((a, b) => (!!a.excluded - !!b.excluded) || (a.priority || 9) - (b.priority || 9) || order[a.status] - order[b.status]);
  const nowFor = new Map((pc.reports[0]?.checks || []).map(c => [checkKey(c), c]));
  async function unexclude(x) {
    if (!window.confirm(`Remove the exclusion on "${x.checkKey}"? It counts again from now on.`)) return;
    try { await api.removePcExclusion(pc.id, x.id); refresh(); } catch (err) { window.alert(err.message); }
  }
  const allPicked = excludable.length > 0 && excludable.every(c => picked.has(checkKey(c)));
  const toggle = k => setPicked(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(excludable.map(checkKey)));
  const chosen = selectable.filter(c => picked.has(checkKey(c)));
  const chosenEx = excludable.filter(c => picked.has(checkKey(c)));
  const refresh = () => { setRaise(null); setGap(null); setExclude(null); setPicked(new Set()); load(); onChanged(); };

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
                    {departments.map(d => <option key={d.id} value={d.id}>{deptLabel(d)}</option>)}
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
              {[['attention', `Needs attention (${n('FAIL') + n('WARN')})`], ['all', `All checks (${r.checks.length})`],
                ['excluded', `Excluded (${pc.exclusions.length})`]].map(([k, l]) => (
                <button key={k} className={`btn btn-sm ${tab === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab(k)}>{l}</button>
              ))}
              {excludable.length > 0 && (
                <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.5rem' }}>
                  <button className="btn btn-ghost btn-sm" disabled={!chosenEx.length} title="Accept the ticked checks on this PC"
                    onClick={() => setExclude(chosenEx)}>
                    Exclude selected ({chosenEx.length})
                  </button>
                  {selectable.length > 0 && (
                    <button className="btn btn-primary btn-sm" disabled={!chosen.length} onClick={() => setRaise(chosen)}>
                      Assign selected ({chosen.length})
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {report > 0 && <p style={{ color: '#6b7280', fontSize: '0.85rem', marginTop: 0 }}>Older report: view only. Assign from the latest report.</p>}
          {tab === 'excluded' ? (pc.exclusions.length === 0 ? (
            <p>Nothing excluded on this PC. Use Exclude on a flagged check to accept it here.</p>
          ) : (
            <table className="data-table">
              <thead><tr><th>Check</th><th>Kept</th><th>Reason</th><th>By</th><th>Now</th><th></th></tr></thead>
              <tbody>
                {pc.exclusions.map(x => {
                  const c = nowFor.get(x.checkKey);
                  const now = !c ? 'Not in latest report' : c.status === 'OK' ? 'OK now'
                    : c.excluded ? `Excluded (${c.status})` : 'Finding changed: counting again';
                  return (
                    <tr key={x.id}>
                      <td title={x.detail || ''}>
                        <div style={{ fontWeight: 600 }}>{c?.short || x.checkKey}</div>
                        <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>{x.detail}</div>
                      </td>
                      <td style={{ fontSize: '0.85rem' }}>{x.mode === 'ALWAYS' ? 'Always' : 'Until it changes'}</td>
                      <td style={{ fontSize: '0.85rem' }}>{x.reason}</td>
                      <td style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{x.by || '?'}<br />{when(x.at)}</td>
                      <td style={{ fontSize: '0.85rem', color: c && !c.excluded && c.status !== 'OK' ? COLOR.FAIL : undefined }}>{now}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => unexclude(x)}>Remove</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )) : !r ? <p>No report yet.</p> : rows.length === 0 ? <p>All checks OK on this report.</p> : (
            <table className="data-table">
              <thead><tr>
                <th style={{ width: 28 }}>
                  {excludable.length > 0 && <input type="checkbox" title="Select all flagged checks" checked={allPicked} onChange={toggleAll} />}
                </th>
                <th style={{ width: 110 }}></th><th style={{ width: 100 }}>Area</th><th>Finding</th><th style={{ width: 150 }}></th>
              </tr></thead>
              <tbody>
                {rows.map(c => {
                  const t = openFor.get(checkKey(c));
                  const canPick = selectable.includes(c);
                  const canTick = excludable.includes(c);
                  return (
                    <tr key={checkKey(c)} style={picked.has(checkKey(c)) && canTick ? { background: '#eff6ff' } : c.excluded ? { opacity: 0.6 } : undefined}>
                      <td>{canTick && <input type="checkbox" checked={picked.has(checkKey(c))} onChange={() => toggle(checkKey(c))} />}</td>
                      <td style={{ whiteSpace: 'nowrap' }}><Badge status={c.status} />{!c.excluded && c.priority && <> <Pri p={c.priority} /></>}</td>
                      <td>{c.area}</td>
                      <td title={c.detail}>
                        <div style={{ fontWeight: c.status === 'OK' || c.excluded ? 400 : 600 }}>{c.short || c.check}</div>
                        {c.status !== 'OK' && <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>{c.summary || c.detail}</div>}
                        {c.excluded && <div style={{ fontSize: '0.8rem', color: '#6b7280' }}>Excluded by {c.excluded.by || 'admin'}: {c.excluded.reason}</div>}
                        {c.exclusionLapsed && <div style={{ fontSize: '0.8rem', color: COLOR.WARN }}>
                          Was excluded, but the finding has changed since. Was: {c.exclusionLapsed.detail}</div>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {c.excluded ? <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>Excluded</span> : <>
                          {t ? <span style={{ fontSize: '0.85rem' }}>#{t.id} · {t.assignedTo?.name || 'unassigned'}</span>
                            : c.reportOnly && c.status !== 'OK' ? <span style={{ fontSize: '0.8rem', color: '#6b7280' }}>Report only</span>
                            : canPick && <button className="btn btn-ghost btn-sm" onClick={() => setRaise([c])}>Assign</button>}
                          {report === 0 && c.status !== 'OK' && (
                            <button className="btn btn-ghost btn-sm" title="Accept this on this PC" onClick={() => setExclude([c])}>Exclude</button>
                          )}
                        </>}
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
      {exclude && <ExcludeDialog pc={pc} checks={exclude} onClose={() => setExclude(null)} onDone={refresh} />}
    </div>
  );
}

export default function PcHealth() {
  const [pcs, setPcs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [assignees, setAssignees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [filter, setFilter] = useState('attention');
  // Office PCs and POS tills are kept apart; "all" shows both together. ?view= wins, then the last choice.
  const VIEWS = ['office', 'pos', 'all'];
  const [view, setViewState] = useState(() => {
    const v = new URLSearchParams(window.location.search).get('view') || localStorage.getItem('pcHealthView');
    return VIEWS.includes(v) ? v : 'office';
  });
  const setView = v => { setViewState(v); localStorage.setItem('pcHealthView', v); };
  const [sort, setSort] = useState({ key: null, dir: 1 });
  // "View PC Health report" on a ticket links here with ?pc=<id>.
  const [open, setOpen] = useState(() => Number(new URLSearchParams(window.location.search).get('pc')) || null);

  const load = () => api.getPcs().then(setPcs).finally(() => setLoading(false));
  useEffect(() => {
    load();
    api.getPcAssignees().then(setAssignees);
    api.getDepartments().then(setDepartments).catch(() => {});
  }, []);

  // A till runs APC_Health -Profile POS, so its report carries the POS checks.
  const isPos = p => p.checks.some(c => c.area === 'POS');
  const tillCount = pcs.filter(p => p.active && isPos(p)).length;
  const inView = view === 'all' ? pcs : pcs.filter(p => (view === 'pos') === isPos(p));
  const active = inView.filter(p => p.active);
  const status = p => (p.silent ? 'SILENT' : p.lastResult || 'SILENT');
  const attention = p => p.silent || p.gaps > 0 || (p.lastResult && p.lastResult !== 'OK');
  // Default order puts the worst PCs first; clicking a column header sorts by it, clicking again reverses.
  const priority = (a, b) => (b.gaps - a.gaps) || (Number(b.silent) - Number(a.silent)) || (topPri(a.checks) - topPri(b.checks))
    || (b.lastFails - a.lastFails) || (b.lastWarns - a.lastWarns);
  const RANK = { FAIL: 0, SILENT: 1, WARN: 2, OK: 3 };
  const openTickets = p => p.tickets.filter(t => t.status !== 'DONE').length;
  const flaggedCount = p => p.checks.filter(c => c.status !== 'OK' && !c.excluded).length;
  const SORTS = {
    name: (a, b) => a.name.localeCompare(b.name),
    dept: (a, b) => (deptLabel(a.department) || '~').localeCompare(deptLabel(b.department) || '~'),
    result: (a, b) => (RANK[status(a)] - RANK[status(b)]) || priority(a, b),
    problems: (a, b) => flaggedCount(b) - flaggedCount(a),
    pri: (a, b) => (topPri(a.checks) - topPri(b.checks)) || (flaggedCount(b) - flaggedCount(a)),
    last: (a, b) => new Date(b.lastReportAt || 0) - new Date(a.lastReportAt || 0),
    signed: (a, b) => (a.signedIn || '~').localeCompare(b.signedIn || '~'),
    tickets: (a, b) => (b.gaps - a.gaps) || (openTickets(b) - openTickets(a)),
  };
  const noDept = active.filter(p => !p.departmentId);
  const shown = (filter === 'all' ? inView : filter === 'retired' ? inView.filter(p => !p.active) : filter === 'nodept' ? noDept : active.filter(attention))
    .sort((a, b) => sort.key ? (SORTS[sort.key](a, b) * sort.dir || a.name.localeCompare(b.name)) : priority(a, b));
  const SortTh = ({ k, children }) => (
    <th style={{ cursor: 'pointer', userSelect: 'none', whiteSpace: 'nowrap' }} title="Click to sort"
      onClick={() => setSort(s => s.key === k ? (s.dir === 1 ? { key: k, dir: -1 } : { key: null, dir: 1 }) : { key: k, dir: 1 })}>
      {children}{sort.key === k ? (sort.dir === 1 ? ' ▼' : ' ▲') : ''}
    </th>
  );
  const count = s => active.filter(p => status(p) === s).length;
  const gaps = active.reduce((n, p) => n + p.gaps, 0);
  // Every exclusion on every PC, with what the PC reports for that check today.
  const exRows = inView.flatMap(p => (p.exclusions || []).map(x => ({ pc: p, x, c: p.checks.find(c => checkKey(c) === x.checkKey) })))
    .sort((a, b) => a.pc.name.localeCompare(b.pc.name) || a.x.checkKey.localeCompare(b.x.checkKey));
  async function unexclude(pc, x) {
    if (!window.confirm(`Remove the exclusion on "${x.checkKey}" for ${pc.name}? It counts again from now on.`)) return;
    try { await api.removePcExclusion(pc.id, x.id); load(); } catch (err) { window.alert(err.message); }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>PC Health</h1>
      </div>
      <p style={{ color: '#6b7280', marginTop: 0 }}>
        Each PC reports itself once a day. Silent means no report for 3 days. A gap means an agent closed
        a ticket but the PC's next report still shows the problem.
      </p>
      <div style={{ display: 'inline-flex', border: '1px solid #d1d5db', borderRadius: 8, overflow: 'hidden', marginTop: '0.5rem' }}>
        {[['office', `Office PCs (${pcs.filter(p => p.active).length - tillCount})`], ['pos', `POS tills (${tillCount})`], ['all', `Everything (${pcs.filter(p => p.active).length})`]].map(([k, label]) => (
          <button key={k} onClick={() => setView(k)}
            style={{ border: 0, padding: '0.45rem 1rem', cursor: 'pointer', fontWeight: 600, fontSize: '0.9rem',
              background: view === k ? '#065f46' : '#fff', color: view === k ? '#fff' : '#374151' }}>{label}</button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap', margin: '1rem 0', fontSize: '1.05rem' }}>
        <span>{active.length} PCs</span>
        <span style={{ color: COLOR.OK }}>{count('OK')} OK</span>
        <span style={{ color: COLOR.WARN }}>{count('WARN')} warn</span>
        <span style={{ color: COLOR.FAIL }}>{count('FAIL')} fail</span>
        <span style={{ color: COLOR.SILENT }}>{count('SILENT')} silent</span>
        <span style={{ color: COLOR.FAIL, fontWeight: gaps ? 700 : 400 }}>{gaps} gaps</span>
      </div>
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        {[['attention', 'Needs attention'], ['all', 'All PCs'],['retired', 'Retired'], ['nodept', `No department (${noDept.length})`], ['excluded', `Exclusions (${exRows.length})`]].map(([k, label]) => (
          <button key={k} className={`btn btn-sm ${filter === k ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>

      {loading ? <div className="loading">Loading...</div> : filter === 'excluded' ? (exRows.length === 0 ? (
        <p>Nothing is excluded on any PC. Open a PC and use Exclude on a flagged check.</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr><th>PC</th><th>Excluded check</th><th>Kept</th><th>Reason</th><th>By</th><th>Now</th><th></th></tr>
          </thead>
          <tbody>
            {exRows.map(({ pc, x, c }) => {
              const now = !c ? 'Not in latest report' : c.status === 'OK' ? 'OK now'
                : c.excluded ? `Excluded (${c.status})` : 'Finding changed: counting again';
              return (
                <tr key={x.id} style={{ opacity: pc.active ? 1 : 0.5 }}>
                  <td style={{ cursor: 'pointer' }} onClick={() => setOpen(pc.id)}>
                    <strong>{pc.name}</strong><br /><span style={{ fontSize: '0.8rem', color: '#6b7280' }}>{pc.active ? pc.serial : 'Retired'}</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c?.short || x.checkKey}</div>
                    <div style={{ fontSize: '0.82rem', color: '#6b7280' }}>{x.detail}</div>
                  </td>
                  <td style={{ fontSize: '0.85rem' }}>{x.mode === 'ALWAYS' ? 'Always' : 'Until it changes'}</td>
                  <td style={{ fontSize: '0.85rem' }}>{x.reason}</td>
                  <td style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{x.by || '?'}<br />{when(x.at)}</td>
                  <td style={{ fontSize: '0.85rem', color: c && !c.excluded && c.status !== 'OK' ? COLOR.FAIL : undefined }}>{now}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn btn-ghost btn-sm" onClick={() => unexclude(pc, x)}>Remove</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )) : shown.length === 0 ? (
        <p>{filter === 'attention' ? 'Nothing needs attention.' : 'No PCs here yet.'}</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <SortTh k="name">PC</SortTh><SortTh k="dept">Department</SortTh><SortTh k="result">Result</SortTh><SortTh k="pri">Priority</SortTh>
              <SortTh k="problems">Problems</SortTh><SortTh k="last">Last report</SortTh>
              <SortTh k="signed">Signed in</SortTh><SortTh k="tickets">Tickets</SortTh>
            </tr>
          </thead>
          <tbody>
            {shown.map(p => {
              const flagged = p.checks.filter(c => c.status !== 'OK' && !c.excluded).sort((a, b) => (a.priority || 9) - (b.priority || 9));
              const top = topPri(p.checks);
              return (
                <tr key={p.id} style={{ cursor: 'pointer', opacity: p.active ? 1 : 0.5 }} onClick={() => setOpen(p.id)}>
                  <td><strong>{p.name}</strong>{view === 'all' && isPos(p) && <span style={{ marginLeft: 6, fontSize: '0.7rem', padding: '1px 6px', borderRadius: 8, background: '#e0e7ff', color: '#3730a3' }}>POS</span>}<br /><span style={{ fontSize: '0.8rem', color: '#6b7280' }}>{p.serial}</span></td>
                  <td>{deptLabel(p.department) || '-'}</td>
                  <td><Badge status={status(p)} /></td>
                  <td>{top < 9 ? <Pri p={top} /> : '-'}</td>
                  <td style={{ fontSize: '0.85rem' }}>{flagged.slice(0, 3).map(c => c.short || c.check).join(', ')}{flagged.length > 3 ? ` +${flagged.length - 3}` : ''}
                    {p.exclusions?.length > 0 && <span style={{ color: '#6b7280' }}>{flagged.length ? ' · ' : ''}{p.exclusions.length} excluded</span>}</td>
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
