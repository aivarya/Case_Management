import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../api';

// CW Compass (vendor support portal) mirror. Read-only; the backend syncs it on a schedule.

const STALE_DAYS = 14;
const PRIO_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const DAY = 24 * 60 * 60 * 1000;

const WAITING_LABELS = {
  OFC: 'Our team',
  CW: 'CW',
  CW_NEVER_REPLIED: 'CW, never replied',
};

function daysSince(d) {
  return d ? Math.floor((Date.now() - new Date(d)) / DAY) : null;
}

function fmtDateTime(d) {
  return d ? new Date(d).toLocaleString() : '-';
}

// Adds the numbers every tab needs. "Idle" counts from the last note, not the portal's
// updatedAt, because CW bulk-touches open tickets.
function enrich(t) {
  const idle = daysSince(t.lastNoteAt || t.createdAt);
  const due = t.slaResolutionDue ? new Date(t.slaResolutionDue) : null;
  return {
    ...t,
    age: daysSince(t.createdAt),
    idle,
    stale: idle >= STALE_DAYS,
    slaOverdue: due && due < new Date() ? daysSince(due) : 0,
  };
}

function byUrgencyThenSilence(a, b) {
  return (PRIO_RANK[a.priority] ?? 9) - (PRIO_RANK[b.priority] ?? 9) || b.idle - a.idle;
}

function PriorityBadge({ priority }) {
  return <span className={`cw-prio cw-prio-${priority}`}>{priority}</span>;
}

function WaitingBadge({ waitingOn }) {
  if (!waitingOn) return null;
  return <span className={`cw-wait cw-wait-${waitingOn.toLowerCase()}`}>{WAITING_LABELS[waitingOn] || waitingOn}</span>;
}

function TicketNo({ t, portalUrl }) {
  return (
    <a className="cw-ticket-no" href={`${portalUrl}/portal/my-tickets/${t.id}`} target="_blank" rel="noreferrer">
      #{t.ticketNumber}
    </a>
  );
}

// Filters for the All outstanding tab. "flag" covers the two tiles that have no column of their own.
const EMPTY_FILTERS = { q: '', requester: '', engineer: '', category: '', priority: '', waitingOn: '', flag: '' };
const FLAG_LABELS = { stale: `Silent ${STALE_DAYS}+ days`, sla: "Past CW's SLA" };

function Stat({ label, value, tone, active, onClick }) {
  return (
    <button type="button" className={`cw-stat${tone ? ` cw-stat-${tone}` : ''}${active ? ' cw-stat-active' : ''}`} onClick={onClick} title="Show these tickets">
      <div className="cw-stat-value">{value}</div>
      <div className="cw-stat-label">{label}</div>
    </button>
  );
}

// Tab 1: tickets where CW posted last and our requester has to act.
function WaitingOnUs({ rows, portalUrl }) {
  const groups = useMemo(() => {
    const m = new Map();
    rows.filter(r => r.waitingOn === 'OFC').sort((a, b) => b.idle - a.idle).forEach(r => {
      const k = r.requester || 'Unknown';
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    return [...m].sort((a, b) => b[1].length - a[1].length);
  }, [rows]);

  if (!groups.length) return <p className="empty-state">Nothing is waiting on our team.</p>;

  return groups.map(([who, list]) => (
    <div key={who} className="cw-group">
      <h2 className="invoice-section-title">{who} <span className="text-muted">({list.length})</span></h2>
      <div className="list-table-wrapper">
        <table className="list-table">
          <thead>
            <tr><th>Ticket</th><th>Priority</th><th>Title</th><th>CW's last note</th><th>Days since</th></tr>
          </thead>
          <tbody>
            {list.map(r => (
              <tr key={r.id}>
                <td><TicketNo t={r} portalUrl={portalUrl} /></td>
                <td><PriorityBadge priority={r.priority} /></td>
                <td>{r.title}</td>
                <td className="cw-note"><span className="text-muted">{r.lastNoteBy}: </span>{r.lastNote || '-'}</td>
                <td className={r.stale ? 'cw-bad' : ''}>{r.idle}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  ));
}

// Tab 2: what to escalate to CW, plus the load each CW engineer carries.
function ChaseCw({ rows, portalUrl }) {
  const chase = rows
    .filter(r => r.waitingOn !== 'OFC' && (r.waitingOn === 'CW_NEVER_REPLIED' || r.slaOverdue || r.stale))
    .sort(byUrgencyThenSilence);

  const engineers = useMemo(() => {
    const m = new Map();
    rows.forEach(r => (r.assignees.length ? r.assignees : ['Unassigned']).forEach(a => {
      if (!m.has(a)) m.set(a, { name: a, open: 0, urgent: 0, stale: 0, never: 0, overdue: 0 });
      const e = m.get(a);
      e.open++;
      if (r.priority === 'urgent') e.urgent++;
      if (r.stale) e.stale++;
      if (r.waitingOn === 'CW_NEVER_REPLIED') e.never++;
      if (r.slaOverdue) e.overdue++;
    }));
    return [...m.values()].sort((a, b) => b.open - a.open);
  }, [rows]);

  return (
    <>
      <h2 className="invoice-section-title">CW engineer load</h2>
      <div className="list-table-wrapper cw-group">
        <table className="list-table">
          <thead>
            <tr><th>Engineer</th><th>Open</th><th>Urgent</th><th>Stale</th><th>Never replied</th><th>Past SLA</th></tr>
          </thead>
          <tbody>
            {engineers.map(e => (
              <tr key={e.name}>
                <td>{e.name}</td><td>{e.open}</td><td>{e.urgent}</td>
                <td className={e.stale ? 'cw-bad' : ''}>{e.stale}</td>
                <td className={e.never ? 'cw-bad' : ''}>{e.never}</td>
                <td>{e.overdue}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="invoice-section-title">To escalate <span className="text-muted">({chase.length})</span></h2>
      {!chase.length ? <p className="empty-state">Nothing to chase.</p> : (
        <div className="list-table-wrapper">
          <table className="list-table">
            <thead>
              <tr><th>Ticket</th><th>Priority</th><th>Title</th><th>CW engineer</th><th>Requester</th><th>Age</th><th>Silent</th><th>Past SLA</th><th>Why</th></tr>
            </thead>
            <tbody>
              {chase.map(r => (
                <tr key={r.id}>
                  <td><TicketNo t={r} portalUrl={portalUrl} /></td>
                  <td><PriorityBadge priority={r.priority} /></td>
                  <td>{r.title}</td>
                  <td>{r.assignees.join(', ') || 'Unassigned'}</td>
                  <td>{r.requester}</td>
                  <td>{r.age}d</td>
                  <td className={r.stale ? 'cw-bad' : ''}>{r.idle}d</td>
                  <td>{r.slaOverdue ? `${r.slaOverdue}d` : '-'}</td>
                  <td>{r.waitingOn === 'CW_NEVER_REPLIED' ? 'Never replied' : r.stale ? 'Silent' : 'Past SLA'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Tab 3: everything outstanding, filterable.
function AllOutstanding({ rows, portalUrl, f, setF }) {
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));
  const filtered = Object.values(f).some(Boolean);
  const options = (pick) => [...new Set(rows.flatMap(pick).filter(Boolean))].sort();

  const shown = rows.filter(r =>
    (!f.q || `${r.ticketNumber} ${r.title}`.toLowerCase().includes(f.q.toLowerCase())) &&
    (!f.requester || r.requester === f.requester) &&
    (!f.engineer || r.assignees.includes(f.engineer)) &&
    (!f.category || r.category === f.category) &&
    (!f.priority || r.priority === f.priority) &&
    (!f.waitingOn || r.waitingOn === f.waitingOn) &&
    (!f.flag || (f.flag === 'stale' ? r.stale : r.slaOverdue))
  ).sort(byUrgencyThenSilence);

  const select = (key, label, values, labels = {}) => (
    <select className="select" value={f[key]} onChange={e => set(key, e.target.value)}>
      <option value="">{label}</option>
      {values.map(v => <option key={v} value={v}>{labels[v] || v}</option>)}
    </select>
  );

  return (
    <>
      <div className="list-filters">
        <input className="input" style={{ maxWidth: 240 }} placeholder="Search number or title" value={f.q} onChange={e => set('q', e.target.value)} />
        {select('requester', 'All requesters', options(r => [r.requester]))}
        {select('engineer', 'All CW engineers', options(r => r.assignees))}
        {select('category', 'All categories', options(r => [r.category]))}
        {select('priority', 'All priorities', Object.keys(PRIO_RANK))}
        {select('waitingOn', 'Waiting on anyone', Object.keys(WAITING_LABELS), WAITING_LABELS)}
        {select('flag', 'Any silence or SLA', Object.keys(FLAG_LABELS), FLAG_LABELS)}
        {filtered && <button className="btn btn-ghost btn-sm" onClick={() => setF(EMPTY_FILTERS)}>Clear filters</button>}
        <span className="text-muted">{shown.length} of {rows.length}</span>
      </div>
      <div className="list-table-wrapper">
        <table className="list-table">
          <thead>
            <tr><th>Ticket</th><th>Priority</th><th>Status</th><th>Title</th><th>Category</th><th>Requester</th><th>CW engineer</th><th>Waiting on</th><th>Age</th><th>Silent</th></tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id}>
                <td><TicketNo t={r} portalUrl={portalUrl} /></td>
                <td><PriorityBadge priority={r.priority} /></td>
                <td className="text-muted">{r.status}</td>
                <td>{r.title}</td>
                <td>{r.category || '-'}</td>
                <td>{r.requester}</td>
                <td>{r.assignees.join(', ') || 'Unassigned'}</td>
                <td><WaitingBadge waitingOn={r.waitingOn} /></td>
                <td>{r.age}d</td>
                <td className={r.stale ? 'cw-bad' : ''}>{r.idle}d</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function CompassPage() {
  const [tab, setTab] = useState('ours');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [filters, setFilters] = useState(EMPTY_FILTERS);

  const load = () => api.getCompass().then(setData).catch(err => setError(err.message));
  useEffect(() => { load(); }, []);

  const sync = async () => {
    setSyncing(true);
    setError('');
    try {
      await api.syncCompass();
      await load();
    } catch (err) {
      setError(err.message);
      load();
    } finally {
      setSyncing(false);
    }
  };

  const rows = useMemo(() => (data?.tickets || []).map(enrich), [data]);
  const portalUrl = data?.portalUrl || 'https://compass.cwsuite.com';
  const last = data?.lastSync;

  // Each tile counts with `match` and, when clicked, opens All outstanding with `preset`.
  const tiles = [
    { label: 'Outstanding', match: () => true, preset: {} },
    { label: 'Urgent', tone: 'warn', match: r => r.priority === 'urgent', preset: { priority: 'urgent' } },
    { label: 'Waiting on our team', match: r => r.waitingOn === 'OFC', preset: { waitingOn: 'OFC' } },
    { label: FLAG_LABELS.stale, tone: 'bad', match: r => r.stale, preset: { flag: 'stale' } },
    { label: FLAG_LABELS.sla, tone: 'bad', match: r => r.slaOverdue, preset: { flag: 'sla' } },
    { label: 'CW never replied', tone: 'bad', match: r => r.waitingOn === 'CW_NEVER_REPLIED', preset: { waitingOn: 'CW_NEVER_REPLIED' } },
  ];
  const sameFilters = (a, b) => Object.keys(EMPTY_FILTERS).every(k => a[k] === b[k]);

  const tabs = [
    ['ours', `Waiting on our team (${rows.filter(r => r.waitingOn === 'OFC').length})`],
    ['cw', 'Chase CW'],
    ['all', `All outstanding (${rows.length})`],
  ];

  return (
    <div className="page">
      <div className="page-header">
        <h1>CW Compass</h1>
        <span className="role-badge role-admin" style={{ fontSize: '0.75rem' }}>Admin Only</span>
      </div>

      <div className="inv-summary-bar">
        <span>
          Last sync: <strong>{fmtDateTime(data?.lastOk?.finishedAt)}</strong>
          {last && !last.ok && last.finishedAt && <span className="cw-bad"> (latest attempt failed: {last.error})</span>}
        </span>
        <span className="text-muted">Read-only copy of the CW portal; changes are made on Compass.</span>
        <div className="cw-actions">
          <a className="btn btn-ghost btn-sm" href={`${portalUrl}/portal/my-tickets?view=project`} target="_blank" rel="noreferrer">Open in Compass</a>
          <button className="btn btn-primary btn-sm" onClick={sync} disabled={syncing}>{syncing ? 'Syncing, about a minute...' : 'Sync now'}</button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}

      {!data ? <div className="loading">Loading...</div> : !data.lastOk ? (
        <p className="empty-state">No sync has completed yet. Press Sync now to pull tickets from Compass.</p>
      ) : (
        <>
          <div className="cw-stats">
            {tiles.map(t => (
              <Stat key={t.label} label={t.label} tone={t.tone} value={rows.filter(t.match).length}
                active={tab === 'all' && sameFilters(filters, { ...EMPTY_FILTERS, ...t.preset })}
                onClick={() => { setFilters({ ...EMPTY_FILTERS, ...t.preset }); setTab('all'); }} />
            ))}
          </div>

          <div className="inv-tabs">
            {tabs.map(([key, label]) => (
              <button key={key} className={`inv-tab${tab === key ? ' inv-tab-active' : ''}`} onClick={() => setTab(key)}>{label}</button>
            ))}
          </div>

          {tab === 'ours' && <WaitingOnUs rows={rows} portalUrl={portalUrl} />}
          {tab === 'cw' && <ChaseCw rows={rows} portalUrl={portalUrl} />}
          {tab === 'all' && <AllOutstanding rows={rows} portalUrl={portalUrl} f={filters} setF={setFilters} />}
        </>
      )}
    </div>
  );
}
