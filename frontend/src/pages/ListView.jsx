import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';
import TicketModal from '../components/TicketModal';
import CreateTicketForm from './CreateTicketForm';
import { SECTIONS, sectionLabel } from '../components/SectionField';
import { deptLabel } from '../dept';

const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITY_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
const STATUS_LABEL = { TODO: 'To do', IN_PROGRESS: 'In progress', IN_REVIEW: 'In review', DONE: 'Done' };
const STATUS_RANK = { TODO: 0, IN_PROGRESS: 1, IN_REVIEW: 2, DONE: 3 };
const PAGE_SIZES = [25, 50, 100];

/* Optional columns. "Ticket" and the row menu are always shown. */
const COLUMNS = [
  { id: 'department', label: 'Department' },
  { id: 'section', label: 'IT Section' },
  { id: 'priority', label: 'Priority' },
  { id: 'status', label: 'Status' },
  { id: 'assignee', label: 'Assignee' },
  { id: 'due', label: 'Due date' },
  { id: 'created', label: 'Created' },
  { id: 'resolution', label: 'Resolution' },
];
const DEFAULT_COLS = ['department', 'section', 'priority', 'status', 'assignee', 'due'];
const COLS_KEY = 'cm.list.columns';

const todayDubai = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const dayKey = (iso) => (iso ? String(iso).slice(0, 10) : null);
const dueText = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const createdText = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Dubai' });
const initialsOf = (name) =>
  (name || '?').split(' ').filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2);

function isOverdue(t) {
  const d = dayKey(t.dueDate);
  return !!d && t.status !== 'DONE' && d < todayDubai();
}

function tabFromParams(searchParams) {
  const f = searchParams.get('filter');
  if (f === 'open') return { tab: 'open', priority: '' };
  if (f === 'overdue') return { tab: 'overdue', priority: '' };
  if (f === 'resolved') return { tab: 'done', priority: '' };
  if (f === 'unassigned') return { tab: 'unassigned', priority: '' };
  if (f === 'critical') return { tab: 'open', priority: 'CRITICAL' };
  return { tab: 'all', priority: '' };
}

function loadCols() {
  try {
    const saved = JSON.parse(localStorage.getItem(COLS_KEY));
    // Requestor was renamed Department when the portal arrived.
    if (Array.isArray(saved) && saved.length) {
      const cols = saved.map(c => (c === 'requestor' ? 'department' : c));
      // Show the IT Section column once to people whose column choice predates it.
      if (!localStorage.getItem('cm.list.sectionAdded')) {
        localStorage.setItem('cm.list.sectionAdded', '1');
        if (!cols.includes('section')) return COLUMNS.map(x => x.id).filter(x => x === 'section' || cols.includes(x));
      }
      return cols;
    }
  } catch { /* ignore */ }
  return DEFAULT_COLS;
}

/* ---------- export ---------- */
const EXPORT_HEADERS = ['Ticket ID', 'Title', 'Department', 'IT Section', 'Reported By', 'Description', 'Priority', 'Status', 'Assigned To', 'Created By', 'Created', 'Due Date', 'Resolution'];
const exportRows = (tickets) => tickets.map(t => [
  t.id, t.title, deptLabel(t) || t.requestor || '', sectionLabel(t.section), t.reportedBy || '', t.description || '', PRIORITY_LABEL[t.priority] || t.priority,
  STATUS_LABEL[t.status] || t.status, t.assignedTo?.name || '', t.createdBy?.name || '',
  createdText(t.createdAt), t.dueDate ? dueText(t.dueDate) : '', t.resolution || '',
]);
function download(blob, ext) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tickets-${todayDubai()}.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportCSV(tickets) {
  const csv = [EXPORT_HEADERS, ...exportRows(tickets)]
    .map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  download(new Blob([csv], { type: 'text/csv' }), 'csv');
}
function exportXLS(tickets) {
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const table = `<table><thead><tr>${EXPORT_HEADERS.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${
    exportRows(tickets).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`;
  const xls = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head><body>${table}</body></html>`;
  download(new Blob([xls], { type: 'application/vnd.ms-excel' }), 'xls');
}

/* ---------- icons ---------- */
const Svg = ({ children, size = 16, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>{children}</svg>
);
const PRIORITY_ICON = {
  CRITICAL: <Svg><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4" /><path d="M12 17h.01" /></Svg>,
  HIGH: <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v6" /><path d="M12 16.5h.01" /></Svg>,
  MEDIUM: <Svg><path d="M6 20v-5" /><path d="M12 20V10" /><path d="M18 20V5" /></Svg>,
  LOW: <Svg><path d="M12 5v14" /><path d="m6 13 6 6 6-6" /></Svg>,
};
const STATUS_ICON = {
  TODO: <Svg><circle cx="12" cy="12" r="8.5" /></Svg>,
  IN_PROGRESS: <Svg><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 3v5h5" /><path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 21v-5h-5" /></Svg>,
  IN_REVIEW: <Svg><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></Svg>,
  DONE: <Svg><path d="m5 12.5 4.5 4.5L19 7.5" /></Svg>,
};
const Chevron = () => <Svg size={14}><path d="m6 9 6 6 6-6" /></Svg>;

/* Popover behind a button. Closes on outside click. */
function Popover({ button, className = '', align = 'right', children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className={`lv-pop-wrap ${className}`} ref={ref} onClick={e => e.stopPropagation()}>
      {button(() => setOpen(o => !o), open)}
      {open && <div className={`lv-pop lv-pop-${align}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

const deptOf = (t) => deptLabel(t) || t.requestor || '';
const waiting = (t) => t.status !== 'DONE' && !t.assignedTo;

export default function ListView() {
  const { user: me } = useAuth();
  const [searchParams] = useSearchParams();
  const initial = useMemo(() => tabFromParams(searchParams), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);

  const [tab, setTab] = useState(initial.tab);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState(initial.priority);
  const [assignee, setAssignee] = useState('');
  const [section, setSection] = useState('');
  const [sortBy, setSortBy] = useState({ field: 'created', dir: 'desc' });
  const [cols, setCols] = useState(loadCols);
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');

  useEffect(() => {
    loadTickets();
    api.getUsers().then(setUsers).catch(() => {});
  }, []);
  useEffect(() => { localStorage.setItem(COLS_KEY, JSON.stringify(cols)); }, [cols]);
  useEffect(() => { setPage(0); }, [tab, search, status, priority, assignee, section, pageSize, sortBy]);

  async function loadTickets() {
    try {
      setTickets(await api.getTickets());
    } finally {
      setLoading(false);
    }
  }

  /* Filters from the toolbar, before the tab is applied, so tab counts follow the toolbar. */
  const base = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter(t => {
      if (status && t.status !== status) return false;
      if (priority && t.priority !== priority) return false;
      if (assignee === 'none' && t.assignedTo) return false;
      if (assignee && assignee !== 'none' && String(t.assignedTo?.id) !== assignee) return false;
      if (section === 'none' && t.section) return false;
      if (section && section !== 'none' && t.section !== section) return false;
      if (q) {
        const hay = `${t.id} ${t.title} ${deptOf(t)} ${sectionLabel(t.section)} ${t.reportedBy || ''} ${t.assignedTo?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tickets, search, status, priority, assignee, section]);

  const counts = useMemo(() => {
    let open = 0, done = 0, overdue = 0, unassigned = 0;
    for (const t of base) {
      if (t.status === 'DONE') done++; else open++;
      if (isOverdue(t)) overdue++;
      if (waiting(t)) unassigned++;
    }
    return { all: base.length, open, done, overdue, unassigned };
  }, [base]);

  const rows = useMemo(() => {
    const list = base.filter(t =>
      tab === 'open' ? t.status !== 'DONE'
        : tab === 'done' ? t.status === 'DONE'
          : tab === 'overdue' ? isOverdue(t)
            : tab === 'unassigned' ? waiting(t)
            : true);
    const dir = sortBy.dir === 'asc' ? 1 : -1;
    const key = {
      ticket: t => t.title.toLowerCase(),
      department: t => deptOf(t).toLowerCase(),
      section: t => sectionLabel(t.section).toLowerCase() || '~',
      priority: t => PRIORITY_RANK[t.priority] ?? 9,
      status: t => STATUS_RANK[t.status] ?? 9,
      assignee: t => (t.assignedTo?.name || '~').toLowerCase(),
      due: t => dayKey(t.dueDate) || (sortBy.dir === 'asc' ? '9999' : '0000'),
      created: t => t.createdAt,
      resolution: t => (t.resolution || '').toLowerCase(),
    }[sortBy.field];
    return [...list].sort((a, b) => {
      const av = key(a), bv = key(b);
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return b.id - a.id;
    });
  }, [base, tab, sortBy]);

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pages - 1);
  const pageRows = rows.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const from = rows.length ? safePage * pageSize + 1 : 0;
  const to = safePage * pageSize + pageRows.length;

  const filtersOn = !!(search || status || priority || assignee || section);
  const show = (id) => cols.includes(id);
  const allOnPage = pageRows.length > 0 && pageRows.every(t => picked.has(t.id));

  function sortOn(field) {
    setSortBy(s => ({ field, dir: s.field === field && s.dir === 'asc' ? 'desc' : 'asc' }));
  }
  function togglePick(id) {
    setPicked(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function togglePage() {
    setPicked(p => {
      const n = new Set(p);
      if (allOnPage) pageRows.forEach(t => n.delete(t.id)); else pageRows.forEach(t => n.add(t.id));
      return n;
    });
  }
  function clearFilters() { setSearch(''); setStatus(''); setPriority(''); setAssignee(''); setSection(''); }

  async function bulkUpdate(data, what) {
    const ids = [...picked];
    if (!ids.length) return;
    setBulkBusy(true);
    setBulkMsg('');
    const results = await Promise.allSettled(ids.map(id => api.updateTicket(id, data)));
    const failed = results.filter(r => r.status === 'rejected').length;
    setBulkBusy(false);
    setBulkMsg(failed
      ? `${ids.length - failed} updated, ${failed} could not be changed (${results.find(r => r.status === 'rejected').reason?.message || 'error'})`
      : `${ids.length} ticket${ids.length === 1 ? '' : 's'} ${what}`);
    setPicked(new Set());
    loadTickets();
  }

  async function assignOne(t, userId) {
    try {
      await api.updateTicket(t.id, { assignedToId: userId });
      loadTickets();
    } catch (e) { alert(e.message); }
  }

  async function moveOne(t, s) {
    try {
      await api.updateTicket(t.id, { status: s });
      loadTickets();
    } catch (e) {
      // Closing needs a resolution, so open the ticket where it can be written.
      if (s === 'DONE') setSelectedTicketId(t.id); else alert(e.message);
    }
  }

  const SortHead = ({ field, children, className = '' }) => {
    const active = sortBy.field === field;
    return (
      <th className={`lv-th ${active ? 'lv-th-active' : ''} ${className}`} onClick={() => sortOn(field)}
        aria-sort={active ? (sortBy.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
        <span className="lv-th-inner">{children}
          {active && <Svg size={14}>{sortBy.dir === 'asc'
            ? <><path d="M12 19V5" /><path d="m6 11 6-6 6 6" /></>
            : <><path d="M12 5v14" /><path d="m6 13 6 6 6-6" /></>}</Svg>}
        </span>
      </th>
    );
  };

  if (loading) return <div className="loading">Loading...</div>;

  const TABS = [
    { id: 'all', label: 'All tickets', n: counts.all },
    { id: 'unassigned', label: 'Unassigned', n: counts.unassigned, warn: true },
    { id: 'open', label: 'Open', n: counts.open },
    { id: 'done', label: 'Done', n: counts.done },
    { id: 'overdue', label: 'Overdue', n: counts.overdue, warn: true },
  ];
  const colCount = 2 + cols.length + 1;

  return (
    <div className="page lv-page">
      <div className="kb-header">
        <div>
          <h1 className="kb-h1 lv-h1">All tickets <span className="lv-pill">{rows.length}</span></h1>
          <p className="kb-sub">Find, prioritize, and manage your service requests.</p>
        </div>
        <div className="lv-actions">
          <Popover button={(toggle) => (
            <button type="button" className="btn btn-ghost lv-btn" onClick={toggle}>
              <Svg size={18}><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M4 19h16" /></Svg>
              Export <Chevron />
            </button>
          )}>
            {(close) => (
              <>
                <button type="button" className="kb-menu-item" onClick={() => { close(); exportCSV(rows); }}>CSV ({rows.length} tickets)</button>
                <button type="button" className="kb-menu-item" onClick={() => { close(); exportXLS(rows); }}>Excel ({rows.length} tickets)</button>
              </>
            )}
          </Popover>
          <button type="button" className="btn btn-primary dx-new" onClick={() => setShowCreate(true)}>+ New ticket</button>
        </div>
      </div>

      <div className="lv-tabs" role="tablist">
        {TABS.map(t => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`lv-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label} <span className={`lv-tab-n ${t.warn && t.n ? 'lv-tab-warn' : ''}`}>{t.n}</span>
          </button>
        ))}
      </div>

      <div className="lv-card">
        <div className="lv-toolbar">
          <label className="kb-search lv-search">
            <Svg size={18}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></Svg>
            <input placeholder="Search tickets, departments or people..." value={search} onChange={e => setSearch(e.target.value)} />
          </label>
          <select className="select kb-filter" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">Status</option>
            {STATUSES.map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select className="select kb-filter" value={priority} onChange={e => setPriority(e.target.value)} aria-label="Priority">
            <option value="">Priority</option>
            {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          <select className="select kb-filter" value={assignee} onChange={e => setAssignee(e.target.value)} aria-label="Assignee">
            <option value="">Assignee</option>
            <option value="none">Unassigned</option>
            {users.filter(u => !u.disabled).map(u => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
          </select>
          <select className="select kb-filter" value={section} onChange={e => setSection(e.target.value)} aria-label="IT Section">
            <option value="">IT Section</option>
            <option value="none">No section</option>
            {SECTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {filtersOn && <button type="button" className="lv-clear" onClick={clearFilters}>Clear filters</button>}
          <Popover className="lv-cols" button={(toggle) => (
            <button type="button" className="btn btn-ghost lv-btn" onClick={toggle}>
              <Svg size={18}><path d="M4 7h10" /><path d="M18 7h2" /><circle cx="16" cy="7" r="2" /><path d="M4 17h4" /><path d="M12 17h8" /><circle cx="10" cy="17" r="2" /></Svg>
              Columns
            </button>
          )}>
            {() => (
              <>
                <div className="kb-menu-heading">Show columns</div>
                {COLUMNS.map(c => (
                  <label key={c.id} className="lv-col-opt">
                    <input type="checkbox" checked={show(c.id)}
                      onChange={() => setCols(cs => cs.includes(c.id)
                        ? cs.filter(x => x !== c.id)
                        : COLUMNS.map(x => x.id).filter(x => x === c.id || cs.includes(x)))} />
                    {c.label}
                  </label>
                ))}
                <button type="button" className="kb-menu-item" onClick={() => setCols(DEFAULT_COLS)}>Reset to default</button>
              </>
            )}
          </Popover>
        </div>

        {picked.size > 0 && (
          <div className="lv-bulk">
            <strong>{picked.size} selected</strong>
            <select className="select kb-filter" value="" disabled={bulkBusy}
              onChange={e => e.target.value && bulkUpdate({ status: e.target.value }, `moved to ${STATUS_LABEL[e.target.value]}`)}>
              <option value="">Set status...</option>
              {STATUSES.filter(s => s !== 'DONE').map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
            <select className="select kb-filter" value="" disabled={bulkBusy}
              onChange={e => {
                const v = e.target.value;
                if (!v) return;
                const u = users.find(x => String(x.id) === v);
                bulkUpdate({ assignedToId: v === 'none' ? null : Number(v) }, v === 'none' ? 'unassigned' : `assigned to ${u?.name}`);
              }}>
              <option value="">Set assignee...</option>
              <option value="none">Unassigned</option>
              {users.filter(u => !u.disabled).map(u => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
            </select>
            <button type="button" className="lv-clear" onClick={() => setPicked(new Set())}>Clear selection</button>
            {bulkBusy && <span className="lv-muted">Updating...</span>}
            <span className="lv-muted lv-bulk-note">Closing needs a resolution, so open each ticket to mark it Done.</span>
          </div>
        )}
        {bulkMsg && picked.size === 0 && (
          <div className="lv-bulk lv-bulk-msg">
            {bulkMsg}
            <button type="button" className="lv-clear" onClick={() => setBulkMsg('')}>Dismiss</button>
          </div>
        )}

        <div className="lv-scroll">
          <table className="lv-table">
            <thead>
              <tr>
                <th className="lv-check-col">
                  <input type="checkbox" className="lv-check" checked={allOnPage} onChange={togglePage} aria-label="Select all on this page" />
                </th>
                <SortHead field="ticket">Ticket</SortHead>
                {show('department') && <SortHead field="department">Department</SortHead>}
                {show('section') && <SortHead field="section">IT Section</SortHead>}
                {show('priority') && <SortHead field="priority">Priority</SortHead>}
                {show('status') && <SortHead field="status">Status</SortHead>}
                {show('assignee') && <SortHead field="assignee">Assignee</SortHead>}
                {show('due') && <SortHead field="due">Due date</SortHead>}
                {show('created') && <SortHead field="created">Created</SortHead>}
                {show('resolution') && <SortHead field="resolution">Resolution</SortHead>}
                <th className="lv-menu-col" aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 && (
                <tr><td colSpan={colCount} className="lv-empty">
                  No tickets found{filtersOn && <> · <button type="button" className="lv-clear" onClick={clearFilters}>Clear filters</button></>}
                </td></tr>
              )}
              {pageRows.map(t => {
                const over = isOverdue(t);
                const on = picked.has(t.id);
                return (
                  <tr key={t.id} className={`lv-row ${over ? 'lv-row-over' : ''} ${on ? 'lv-row-on' : ''}`}
                    onClick={() => setSelectedTicketId(t.id)}>
                    <td className="lv-check-col" onClick={e => e.stopPropagation()}>
                      <input type="checkbox" className="lv-check" checked={on} onChange={() => togglePick(t.id)} aria-label={`Select ticket ${t.id}`} />
                    </td>
                    <td className="lv-ticket">
                      <div className="lv-title">{t.title}</div>
                      <div className="lv-meta">#{t.id} · Created {createdText(t.createdAt)}</div>
                    </td>
                    {show('department') && (
                      <td>{deptOf(t) || <span className="lv-muted">-</span>}
                        {t.reportedBy && <div className="lv-meta">{t.reportedBy}</div>}</td>
                    )}
                    {show('section') && (
                      <td>{sectionLabel(t.section) || <span className="lv-muted">-</span>}</td>
                    )}
                    {show('priority') && (
                      <td><span className={`lv-tag kb-prio-${t.priority.toLowerCase()}`}>{PRIORITY_ICON[t.priority]}{PRIORITY_LABEL[t.priority]}</span></td>
                    )}
                    {show('status') && (
                      <td><span className={`lv-tag lv-st-${t.status.toLowerCase()}`}>{STATUS_ICON[t.status]}{STATUS_LABEL[t.status]}</span></td>
                    )}
                    {show('assignee') && (
                      <td>{t.assignedTo
                        ? <span className="kb-who"><span className="dx-avatar">{initialsOf(t.assignedTo.name)}</span>{t.assignedTo.name}</span>
                        : <span className="kb-unassigned">Unassigned</span>}</td>
                    )}
                    {show('due') && (
                      <td className="lv-due">
                        {t.dueDate ? dueText(t.dueDate) : <span className="lv-muted">-</span>}
                        {over && <div><span className="lv-over-chip">Overdue</span></div>}
                      </td>
                    )}
                    {show('created') && <td className="lv-due">{createdText(t.createdAt)}</td>}
                    {show('resolution') && <td className="lv-res">{t.resolution || <span className="lv-muted">-</span>}</td>}
                    <td className="lv-menu-col">
                      <Popover button={(toggle) => (
                        <button type="button" className="kb-dots" aria-label={`Actions for ticket ${t.id}`} onClick={toggle}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
                        </button>
                      )}>
                        {(close) => (
                          <>
                            <button type="button" className="kb-menu-item" onClick={() => { close(); setSelectedTicketId(t.id); }}>Open ticket</button>
                            {waiting(t) && me && <button type="button" className="kb-menu-item" onClick={() => { close(); assignOne(t, me.id); }}>Assign to me</button>}
                            <div className="kb-menu-heading">Assign to</div>
                            {users.filter(u => !u.disabled && u.id !== t.assignedTo?.id).map(u => (
                              <button key={u.id} type="button" className="kb-menu-item" onClick={() => { close(); assignOne(t, u.id); }}>{u.name}</button>
                            ))}
                            <div className="kb-menu-heading">Move to</div>
                            {STATUSES.map(s => (
                              <button key={s} type="button" className={`kb-menu-item ${t.status === s ? 'active' : ''}`}
                                disabled={t.status === s} onClick={() => { close(); moveOne(t, s); }}>{STATUS_LABEL[s]}</button>
                            ))}
                          </>
                        )}
                      </Popover>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="lv-foot">
          <span className="lv-muted">Showing {from}-{to} of {rows.length} ticket{rows.length === 1 ? '' : 's'}</span>
          <div className="lv-pager">
            <select className="select lv-size" value={pageSize} onChange={e => setPageSize(Number(e.target.value))} aria-label="Rows per page">
              {PAGE_SIZES.map(n => <option key={n} value={n}>{n} per page</option>)}
            </select>
            <button type="button" className="kb-iconbtn lv-pg" disabled={safePage === 0} onClick={() => setPage(safePage - 1)} aria-label="Previous page">
              <Svg><path d="m15 6-6 6 6 6" /></Svg>
            </button>
            {pages > 1 && <span className="lv-muted lv-pg-of">{safePage + 1} / {pages}</span>}
            <button type="button" className="kb-iconbtn lv-pg" disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)} aria-label="Next page">
              <Svg><path d="m9 6 6 6-6 6" /></Svg>
            </button>
          </div>
        </div>
      </div>

      <p className="lv-hint">
        <Svg size={18}><circle cx="12" cy="12" r="9" /><path d="M12 11v5" /><path d="M12 8h.01" /></Svg>
        Select tickets to update status or assignee in bulk.
      </p>

      {showCreate && (
        <CreateTicketForm onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); loadTickets(); }} />
      )}
      {selectedTicketId && (
        <TicketModal ticketId={selectedTicketId} onClose={() => setSelectedTicketId(null)} onUpdated={loadTickets} />
      )}
    </div>
  );
}
