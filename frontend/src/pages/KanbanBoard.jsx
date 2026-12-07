import React, { useState, useEffect, useMemo, useRef } from 'react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { api } from '../api';
import { useAuth } from '../App';
import TicketModal from '../components/TicketModal';
import CreateTicketForm from './CreateTicketForm';
import { deptLabel } from '../dept';

// Unassigned is not a status: it holds To do tickets nobody owns yet (portal tickets land here).
const COLUMNS = [
  { id: 'UNASSIGNED', label: 'Unassigned', empty: 'Nothing waiting for an owner' },
  { id: 'TODO', label: 'To do', empty: 'No tickets to do' },
  { id: 'IN_PROGRESS', label: 'In progress', empty: 'No tickets in progress' },
  { id: 'IN_REVIEW', label: 'In review', empty: 'No tickets in review' },
  { id: 'DONE', label: 'Done', empty: 'No tickets done' },
];
const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
const PRIORITY_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const PRIORITY_RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const SORTS = [
  { id: 'updated', label: 'Recently updated' },
  { id: 'due', label: 'Due date' },
  { id: 'priority', label: 'Priority' },
];

const todayDubai = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Dubai' });
const dayKey = (iso) => (iso ? String(iso).slice(0, 10) : null);
const shortDate = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const initialsOf = (name) =>
  (name || '?').split(' ').filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2);

function isOverdue(t) {
  const d = dayKey(t.dueDate);
  return !!d && t.status !== 'DONE' && d < todayDubai();
}

function sortTickets(list, sort) {
  const copy = [...list];
  if (sort === 'due') {
    copy.sort((a, b) => (dayKey(a.dueDate) || '9999').localeCompare(dayKey(b.dueDate) || '9999'));
  } else if (sort === 'priority') {
    copy.sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9));
  } else {
    copy.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  }
  return copy;
}

/* Small popover menu behind a "..." button. Closes on outside click. */
function DotsMenu({ items, label }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="kb-menu" ref={ref} onClick={e => e.stopPropagation()}>
      <button type="button" className="kb-dots" aria-label={label} onClick={() => setOpen(o => !o)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
      </button>
      {open && (
        <div className="kb-menu-pop">
          {items.map((it, i) => it.heading
            ? <div key={i} className="kb-menu-heading">{it.heading}</div>
            : (
              <button key={i} type="button" className={`kb-menu-item ${it.active ? 'active' : ''}`}
                disabled={it.disabled}
                onClick={() => { setOpen(false); it.onClick(); }}>
                {it.label}
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

const columnOf = (t) => (t.status === 'TODO' && !t.assignedTo ? 'UNASSIGNED' : t.status);

function BoardCard({ ticket, onOpen, onMove, onAssign, me, agents }) {
  const overdue = isOverdue(ticket);
  const done = ticket.status === 'DONE';
  const waiting = columnOf(ticket) === 'UNASSIGNED';
  const moveItems = COLUMNS.filter(c => c.id !== 'UNASSIGNED' && c.id !== ticket.status)
    .map(c => ({ label: c.label, onClick: () => onMove(ticket.id, c.id) }));
  const assignItems = agents.filter(u => !u.disabled && u.id !== ticket.assignedTo?.id)
    .map(u => ({ label: u.id === me?.id ? `${u.name} (me)` : u.name, onClick: () => onAssign(ticket.id, u.id) }));
  return (
    <div className={`kb-card ${overdue ? 'overdue' : ''}`} onClick={() => onOpen(ticket.id)}>
      <div className="kb-card-top">
        <span className={`kb-prio kb-prio-${(ticket.priority || 'MEDIUM').toLowerCase()}`}>
          {PRIORITY_LABEL[ticket.priority] || ticket.priority}
        </span>
        <DotsMenu label="Ticket actions" items={[
          { label: 'Open ticket', onClick: () => onOpen(ticket.id) },
          { heading: 'Move to' },
          ...moveItems,
          { heading: 'Assign to' },
          ...assignItems,
        ]} />
      </div>
      <div className="kb-card-title">
        <span>{ticket.title}</span>
        {done && (
          <svg className="kb-done" width="20" height="20" viewBox="0 0 24 24" aria-label="Done">
            <circle cx="12" cy="12" r="11" fill="currentColor"/>
            <path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        )}
      </div>
      {ticket.department && <div className="kb-dept">{deptLabel(ticket)}{ticket.reportedBy ? ` · ${ticket.reportedBy}` : ''}</div>}
      {waiting && me && (
        <button type="button" className="btn btn-primary btn-sm kb-take"
          onClick={e => { e.stopPropagation(); onAssign(ticket.id, me.id); }}>Assign to me</button>
      )}
      <div className="kb-card-foot">
        {ticket.assignedTo
          ? <span className="kb-who"><span className="dx-avatar">{initialsOf(ticket.assignedTo.name)}</span>{ticket.assignedTo.name}</span>
          : <span className="kb-who kb-unassigned">Unassigned</span>}
        {ticket.dueDate && (
          overdue
            ? <span className="kb-due kb-due-over">Overdue · {shortDate(ticket.dueDate)}</span>
            : (
              <span className="kb-due">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>
                Due {shortDate(ticket.dueDate)}
              </span>
            )
        )}
      </div>
    </div>
  );
}

export default function KanbanBoard() {
  const { user } = useAuth();
  const [tickets, setTickets] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState('');
  const [assignee, setAssignee] = useState('');
  const [priority, setPriority] = useState('');
  const [onlyMine, setOnlyMine] = useState(false);
  const [sorts, setSorts] = useState({});
  // Cards rendered per column. Done holds years of history, so render it in pages.
  const PAGE = 30;
  const [shown, setShown] = useState({});

  useEffect(() => {
    loadTickets();
    api.getUsers().then(setUsers).catch(() => {});
  }, []);

  async function loadTickets() {
    try {
      const data = await api.getTickets();
      setTickets(data);
    } finally {
      setLoading(false);
    }
  }

  async function moveTicket(ticketId, newStatus) {
    setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, status: newStatus, updatedAt: new Date().toISOString() } : t));
    try {
      await api.updateTicket(ticketId, { status: newStatus });
    } catch {
      loadTickets();
    }
  }

  async function assignTicket(ticketId, userId) {
    const who = users.find(u => u.id === userId);
    setTickets(prev => prev.map(t => t.id === ticketId ? { ...t, assignedTo: who ? { id: who.id, name: who.name } : t.assignedTo, updatedAt: new Date().toISOString() } : t));
    try {
      await api.updateTicket(ticketId, { assignedToId: userId });
    } finally {
      loadTickets();
    }
  }

  function onDragEnd({ destination, source, draggableId }) {
    if (!destination || destination.droppableId === source.droppableId) return;
    // Dropping on Unassigned is blocked; leaving it only changes status (UNASSIGNED to TODO is a no-op).
    if (destination.droppableId === 'UNASSIGNED') return;
    if (source.droppableId === 'UNASSIGNED' && destination.droppableId === 'TODO') return;
    moveTicket(Number(draggableId), destination.droppableId);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tickets.filter(t => {
      if (q && !(`${t.title} ${t.id} ${deptLabel(t)} ${t.requestor || ''} ${t.reportedBy || ''}`.toLowerCase().includes(q))) return false;
      if (assignee === 'none' && t.assignedTo) return false;
      if (assignee && assignee !== 'none' && String(t.assignedTo?.id) !== assignee) return false;
      if (priority && t.priority !== priority) return false;
      if (onlyMine && t.assignedTo?.id !== user?.id) return false;
      return true;
    });
  }, [tickets, search, assignee, priority, onlyMine, user]);

  const filtersOn = !!(search || assignee || priority || onlyMine);
  const clearFilters = () => { setSearch(''); setAssignee(''); setPriority(''); setOnlyMine(false); };

  if (loading) return <div className="loading">Loading...</div>;

  return (
    <div className="page kb-page">
      <div className="kb-header">
        <div>
          <h1 className="kb-h1">Kanban board</h1>
          <p className="kb-sub">Track tickets from intake to resolution</p>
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
        <span className="kb-count">{filtered.length} {filtered.length === 1 ? 'ticket' : 'tickets'}</span>
        <span className="kb-divider" />
        <button type="button" className={`kb-iconbtn ${filtersOn ? 'on' : ''}`}
          title={filtersOn ? 'Clear filters' : 'No filters applied'} onClick={clearFilters} disabled={!filtersOn}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round"><path d="M3 4.5h18l-7 8.5v6l-4 1.5v-7.5z"/></svg>
        </button>
      </div>

      <DragDropContext onDragEnd={onDragEnd}>
        <div className="kb-board">
          {COLUMNS.map(col => {
            const sort = sorts[col.id] || (col.id === 'DONE' ? 'updated' : 'due');
            const list = sortTickets(filtered.filter(t => columnOf(t) === col.id), sort);
            const limit = shown[col.id] || PAGE;
            const visible = list.slice(0, limit);
            const hidden = list.length - visible.length;
            return (
              <div key={col.id} className={`kb-col ${col.id === 'UNASSIGNED' ? 'kb-col-unassigned' : ''}`}>
                <div className="kb-col-head">
                  <span className="kb-col-dot" />
                  <span className="kb-col-title">{col.label}</span>
                  <span className="kb-col-count">{list.length}</span>
                  <DotsMenu label={`${col.label} options`} items={[
                    { heading: 'Sort by' },
                    ...SORTS.map(s => ({ label: s.label, active: s.id === sort, onClick: () => setSorts(p => ({ ...p, [col.id]: s.id })) })),
                    ...(col.id === 'TODO' ? [{ heading: 'Actions' }, { label: 'Add ticket', onClick: () => setShowCreate(true) }] : []),
                  ]} />
                </div>
                <Droppable droppableId={col.id} isDropDisabled={col.id === 'UNASSIGNED'}>
                  {(provided, snapshot) => (
                    <div ref={provided.innerRef} {...provided.droppableProps}
                      className={`kb-col-body ${snapshot.isDraggingOver ? 'drag-over' : ''}`}>
                      {visible.map((ticket, index) => (
                        <Draggable key={ticket.id} draggableId={String(ticket.id)} index={index}>
                          {(p, s) => (
                            <div ref={p.innerRef} {...p.draggableProps} {...p.dragHandleProps}
                              style={{ ...p.draggableProps.style, opacity: s.isDragging ? 0.85 : 1 }}>
                              <BoardCard ticket={ticket} onOpen={setSelectedTicketId} onMove={moveTicket}
                                onAssign={assignTicket} me={user} agents={users} />
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {provided.placeholder}
                      {hidden > 0 && (
                        <button type="button" className="kb-more"
                          onClick={() => setShown(p => ({ ...p, [col.id]: limit + PAGE }))}>
                          Show {Math.min(PAGE, hidden)} more of {hidden}
                        </button>
                      )}
                      {list.length === 0 && !snapshot.isDraggingOver && (
                        <div className="kb-empty">
                          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="M3 13l2.5-7h13L21 13v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1.5 2.5h5L16 13h5"/></svg>
                          <strong>{filtersOn ? 'No matching tickets' : col.empty}</strong>
                          <span>{col.id === 'UNASSIGNED' ? 'Portal tickets arrive here' : 'Drag a ticket here'}</span>
                        </div>
                      )}
                      {col.id === 'TODO' && (
                        <button type="button" className="kb-add" onClick={() => setShowCreate(true)}>+ Add ticket</button>
                      )}
                    </div>
                  )}
                </Droppable>
              </div>
            );
          })}
        </div>
      </DragDropContext>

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
