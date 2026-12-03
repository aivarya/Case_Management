import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import TicketModal from '../components/TicketModal';
import CreateTicketForm from './CreateTicketForm';

const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITY_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const STATUS_LABEL = { TODO: 'To do', IN_PROGRESS: 'In progress', IN_REVIEW: 'In review', DONE: 'Done' };
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_IN_CELL = 3;

/* Dates are handled as YYYY-MM-DD keys. Due dates are stored as midnight UTC,
   so the first ten characters are the due day. "Today" is Dubai's today. */
const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const dayKey = (iso) => (iso ? String(iso).slice(0, 10) : null);
const toDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const toKey = (date) => date.toISOString().slice(0, 10);
const addDays = (key, n) => { const d = toDate(key); d.setUTCDate(d.getUTCDate() + n); return toKey(d); };
const mondayOf = (key) => { const d = toDate(key); return addDays(key, -((d.getUTCDay() + 6) % 7)); };
const fmt = (key, opts) => toDate(key).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
const initialsOf = (name) =>
  (name || '?').split(' ').filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2);

const isOverdue = (t, today) => { const d = dayKey(t.dueDate); return !!d && t.status !== 'DONE' && d < today; };
const byPriority = (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);

const CalIcon = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
);
const DoneIcon = () => (
  <svg className="cal-ev-icon cal-ev-done" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
);
const OverIcon = () => (
  <svg className="cal-ev-icon cal-ev-over" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9.5"/><path d="M12 7v6" strokeLinecap="round"/><circle cx="12" cy="16.5" r="0.6" fill="currentColor"/></svg>
);

function EventChip({ ticket, today, onOpen }) {
  const over = isOverdue(ticket, today);
  return (
    <button type="button" title={ticket.title}
      className={`cal-ev cal-ev-${(ticket.priority || 'MEDIUM').toLowerCase()} ${ticket.status === 'DONE' ? 'is-done' : ''}`}
      onClick={(e) => { e.stopPropagation(); onOpen(ticket.id); }}>
      <span className="cal-ev-title">{ticket.title}</span>
      {ticket.status === 'DONE' ? <DoneIcon /> : over ? <OverIcon /> : null}
    </button>
  );
}

function SideCard({ ticket, today, onOpen, overdue }) {
  const due = dayKey(ticket.dueDate);
  const prio = (ticket.priority || 'MEDIUM').toLowerCase();
  return (
    <div className={`cal-side-card cal-side-${prio}`} onClick={() => onOpen(ticket.id)}>
      <div className="cal-side-title">{ticket.title}</div>
      <div className="cal-side-tags">
        <span className={`kb-prio kb-prio-${prio}`}>{PRIORITY_LABEL[ticket.priority] || ticket.priority}</span>
        {!overdue && (
          <span className={`cal-status cal-status-${(ticket.status || '').toLowerCase()}`}>
            {ticket.status === 'DONE' && (
              <svg width="15" height="15" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
            )}
            {STATUS_LABEL[ticket.status] || ticket.status}
          </span>
        )}
      </div>
      {!overdue && (
        ticket.assignedTo
          ? <div className="cal-side-row"><span className="dx-avatar">{initialsOf(ticket.assignedTo.name)}</span>{ticket.assignedTo.name}</div>
          : <div className="cal-side-row kb-unassigned">Unassigned</div>
      )}
      <div className="cal-side-row cal-side-muted">
        <CalIcon size={18} />
        {due === today ? 'Due today' : `Due ${fmt(due, { day: 'numeric', month: 'short' })}`}
      </div>
      {overdue && (
        <button type="button" className="cal-side-link" onClick={(e) => { e.stopPropagation(); onOpen(ticket.id); }}>
          View ticket →
        </button>
      )}
    </div>
  );
}

export default function CalendarView() {
  const { user } = useAuth();
  const today = todayKey();
  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [view, setView] = useState('month');
  const [cursor, setCursor] = useState(today);      // any day inside the shown month or week
  const [selected, setSelected] = useState(today);  // day shown in the side panel
  const [expanded, setExpanded] = useState(null);   // day whose "+N more" is open

  useEffect(() => {
    loadTickets();
    api.getUsers().then(setUsers).catch(() => {});
  }, []);

  async function loadTickets() {
    try {
      setTickets(await api.getTickets());
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter(t => {
      if (!t.dueDate) return false;
      if (q && !(`${t.title} ${t.id} ${t.requestor || ''} ${t.reportedBy || ''}`.toLowerCase().includes(q))) return false;
      if (assignee === 'none' && t.assignedTo) return false;
      if (assignee && assignee !== 'none' && String(t.assignedTo?.id) !== assignee) return false;
      if (priority && t.priority !== priority) return false;
      if (onlyMine && t.assignedTo?.id !== user?.id) return false;
      return true;
    });
  }, [tickets, search, assignee, priority, onlyMine, user]);

  const byDay = useMemo(() => {
    const map = {};
    for (const t of filtered) (map[dayKey(t.dueDate)] ||= []).push(t);
    for (const k in map) map[k].sort(byPriority);
    return map;
  }, [filtered]);

  const overdue = useMemo(
    () => filtered.filter(t => isOverdue(t, today)).sort((a, b) => dayKey(b.dueDate).localeCompare(dayKey(a.dueDate))),
    [filtered, today]
  );

  const monthStart = cursor.slice(0, 8) + '01';
  const days = useMemo(() => {
    if (view === 'week') {
      const start = mondayOf(cursor);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const start = mondayOf(monthStart);
    const last = toDate(monthStart); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
    const end = addDays(mondayOf(toKey(last)), 6);
    const out = [];
    for (let d = start; d <= end; d = addDays(d, 1)) out.push(d);
    return out;
  }, [view, cursor, monthStart]);

  function step(dir) {
    setExpanded(null);
    if (view === 'week') return setCursor(addDays(cursor, 7 * dir));
    const d = toDate(monthStart); d.setUTCMonth(d.getUTCMonth() + dir);
    setCursor(toKey(d));
  }
  const goToday = () => { setCursor(today); setSelected(today); setExpanded(null); };

  const heading = view === 'week'
    ? `${fmt(days[0], { day: 'numeric', month: 'short' })} to ${fmt(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
    : fmt(monthStart, { month: 'long', year: 'numeric' });

  // Agenda: from the start of the shown month, every day that has tickets, for 60 days.
  const agendaDays = useMemo(() => {
    const out = [];
    for (let i = 0, d = monthStart; i < 60; i++, d = addDays(d, 1)) if (byDay[d]) out.push(d);
    return out;
  }, [byDay, monthStart]);

  const selectedList = byDay[selected] || [];
  const overdueInPanel = overdue.filter(t => dayKey(t.dueDate) !== selected);

  if (loading) return <div className="loading">Loading...</div>;

  return (
    <div className="page kb-page">
      <div className="kb-header">
        <div>
          <h1 className="kb-h1">Calendar</h1>
          <p className="kb-sub">Plan ticket deadlines and stay ahead of overdue work</p>
        </div>
        <button className="btn btn-primary dx-new" onClick={() => setShowCreate(true)}>+ New ticket</button>
      </div>

      <div className="kb-toolbar">
        <label className="kb-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search tickets..." />
        </label>
        <select className="dx-select kb-filter" value={assignee} onChange={e => setAssignee(e.target.value)}>
          <option value="">Assignee</option>
          <option value="none">Unassigned</option>
          {users.filter(u => !u.disabled).map(u => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
        </select>
        <select className="dx-select kb-filter" value={priority} onChange={e => setPriority(e.target.value)}>
          <option value="">Priority</option>
          {PRIORITIES.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
        <span className="kb-divider" />
        <label className="kb-toggle">
          <input type="checkbox" checked={onlyMine} onChange={e => setOnlyMine(e.target.checked)} />
          <span className="kb-switch" />
          Only my tickets
        </label>
      </div>

      <div className="cal-layout">
        <section className="cal-main">
          <div className="cal-head">
            <h2 className="cal-title">{heading}</h2>
            <div className="cal-nav">
              <button type="button" className="cal-navbtn" aria-label="Previous" onClick={() => step(-1)}>‹</button>
              <button type="button" className="cal-navbtn cal-today-btn" onClick={goToday}>Today</button>
              <button type="button" className="cal-navbtn" aria-label="Next" onClick={() => step(1)}>›</button>
            </div>
            <div className="cal-views">
              {['month', 'week', 'agenda'].map(v => (
                <button key={v} type="button" className={view === v ? 'active' : ''} onClick={() => { setView(v); setExpanded(null); }}>
                  {v[0].toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="cal-legend">
            {PRIORITIES.map(p => (
              <span key={p}><i className={`cal-dot cal-dot-${p.toLowerCase()}`} />{PRIORITY_LABEL[p]}</span>
            ))}
          </div>

          {view === 'agenda' ? (
            <div className="cal-agenda">
              {agendaDays.length === 0 && <div className="cal-agenda-empty">No tickets due in the next 60 days</div>}
              {agendaDays.map(d => (
                <div key={d} className={`cal-agenda-day ${d === today ? 'is-today' : ''}`}>
                  <div className="cal-agenda-date">
                    <strong>{fmt(d, { day: 'numeric' })}</strong>
                    <span>{fmt(d, { weekday: 'short' })} {fmt(d, { month: 'short' })}</span>
                  </div>
                  <div className="cal-agenda-list">
                    {byDay[d].map(t => <EventChip key={t.id} ticket={t} today={today} onOpen={setSelectedTicketId} />)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className={`cal-grid ${view === 'week' ? 'cal-grid-week' : ''}`}>
              {WEEKDAYS.map(w => <div key={w} className="cal-wd">{w.toUpperCase()}</div>)}
              {days.map(d => {
                const list = byDay[d] || [];
                const open = expanded === d || view === 'week';
                const show = open ? list : list.slice(0, MAX_IN_CELL);
                const outside = view === 'month' && d.slice(0, 7) !== monthStart.slice(0, 7);
                const dow = (toDate(d).getUTCDay() + 6) % 7;
                return (
                  <div key={d}
                    className={`cal-cell ${outside ? 'is-outside' : ''} ${dow >= 5 ? 'is-weekend' : ''} ${d === today ? 'is-today' : ''} ${d === selected ? 'is-selected' : ''}`}
                    onClick={() => setSelected(d)}>
                    <span className="cal-num">{fmt(d, { day: 'numeric' })}</span>
                    <div className="cal-evs">
                      {show.map(t => <EventChip key={t.id} ticket={t} today={today} onOpen={setSelectedTicketId} />)}
                      {list.length > show.length && (
                        <button type="button" className="cal-more"
                          onClick={(e) => { e.stopPropagation(); setExpanded(d); setSelected(d); }}>
                          +{list.length - show.length} more
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <aside className="cal-side">
          <div className="cal-side-head">
            <h2>{fmt(selected, { weekday: 'long' })}, {fmt(selected, { day: 'numeric', month: 'short' })}</h2>
            {selected === today && <span className="cal-today-tag">Today</span>}
          </div>

          <h3 className="cal-side-count">
            {selectedList.length === 0 ? 'No tickets due' : `${selectedList.length} ${selectedList.length === 1 ? 'ticket' : 'tickets'} due`}
          </h3>
          <div className="cal-side-list">
            {selectedList.map(t => <SideCard key={t.id} ticket={t} today={today} onOpen={setSelectedTicketId} />)}
          </div>

          {overdueInPanel.length > 0 && (
            <div className="cal-overdue">
              <h3>{overdueInPanel.length} overdue {overdueInPanel.length === 1 ? 'ticket' : 'tickets'}</h3>
              <div className="cal-overdue-list">
                {overdueInPanel.map(t => <SideCard key={t.id} ticket={t} today={today} onOpen={setSelectedTicketId} overdue />)}
              </div>
            </div>
          )}

          <p className="cal-hint">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="9.5"/><path d="M12 11v5.5" strokeLinecap="round"/><circle cx="12" cy="7.8" r="0.6" fill="currentColor"/></svg>
            Select a date to see its tickets
          </p>
        </aside>
      </div>

      {showCreate && (
        <CreateTicketForm
          onClose={() => setShowCreate(false)}
          onCreated={() => { setShowCreate(false); loadTickets(); }}
        />
      )}

      {selectedTicketId && (
        <TicketModal
          ticketId={selectedTicketId}
          onClose={() => setSelectedTicketId(null)}
          onUpdated={loadTickets}
        />
      )}
    </div>
  );
}
