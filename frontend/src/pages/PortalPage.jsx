import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';

const URGENCY = [
  { id: 'LOW', label: 'Low', hint: 'It can wait a few days' },
  { id: 'MEDIUM', label: 'Medium', hint: 'Slowing us down' },
  { id: 'HIGH', label: 'High', hint: 'We cannot work or sell' },
];
const PRIORITY_LABEL = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const STATUS_LABEL = { TODO: 'Waiting for IT', IN_PROGRESS: 'Being worked on', IN_REVIEW: 'Being checked', DONE: 'Done' };
const when = (iso) => new Date(iso).toLocaleString('en-GB', {
  day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai',
});
const NAME_KEY = 'cm.portal.contact';

export default function PortalPage() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState('raise');
  const [contacts, setContacts] = useState([]);
  const [tickets, setTickets] = useState([]);
  const [openId, setOpenId] = useState(null);
  const [flash, setFlash] = useState('');

  const loadContacts = () => api.portalContacts().then(c => c && setContacts(c)).catch(() => {});
  const loadTickets = () => api.portalTickets().then(t => t && setTickets(t)).catch(() => {});
  useEffect(() => { loadContacts(); loadTickets(); }, []);

  async function logout() {
    await api.logout();
    setUser(null);
    navigate('/login');
  }

  const openCount = tickets.filter(t => t.status !== 'DONE').length;
  const dept = user?.department?.name || 'Department';

  return (
    <div className="pt-shell">
      <header className="pt-top">
        <div className="navbar-brand">
          <img className="navbar-logo" src="/brand-mark.png" alt="Organic Foods and Cafe" />
          <div>
            <div className="navbar-title">IT Help</div>
            <div className="pt-dept">{dept}</div>
          </div>
        </div>
        <button type="button" className="btn btn-ghost" onClick={logout}>Log out</button>
      </header>

      <main className="pt-main">
        <nav className="lv-tabs" role="tablist">
          {[
            { id: 'raise', label: 'Raise a ticket' },
            { id: 'tickets', label: 'Our tickets', n: openCount },
            { id: 'contacts', label: 'Contacts', n: contacts.length },
          ].map(t => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
              className={`lv-tab ${tab === t.id ? 'active' : ''}`} onClick={() => { setTab(t.id); setFlash(''); }}>
              {t.label}{t.n !== undefined && <span className="lv-tab-n">{t.n}</span>}
            </button>
          ))}
        </nav>

        {flash && <div className="pt-flash">{flash}</div>}

        {tab === 'raise' && (
          <RaiseForm dept={dept} contacts={contacts} onAddContact={() => setTab('contacts')}
            onRaised={(t) => { loadTickets(); setFlash(`Ticket #${t.id} is with IT. You can follow it under "Our tickets".`); setTab('tickets'); }} />
        )}
        {tab === 'tickets' && <TicketList tickets={tickets} onOpen={setOpenId} />}
        {tab === 'contacts' && <Contacts contacts={contacts} reload={loadContacts} />}
      </main>

      {openId && (
        <TicketDetail id={openId} contacts={contacts} onClose={() => { setOpenId(null); loadTickets(); }} />
      )}
    </div>
  );
}

/* Remembers the last name picked on this device, since the login is shared. */
function useContactChoice(contacts) {
  const [contactId, setContactId] = useState(() => localStorage.getItem(NAME_KEY) || '');
  useEffect(() => {
    if (contactId && contacts.length && !contacts.some(c => String(c.id) === contactId)) setContactId('');
  }, [contacts, contactId]);
  const choose = (v) => { setContactId(v); if (v) localStorage.setItem(NAME_KEY, v); };
  return [contactId, choose];
}

function RaiseForm({ dept, contacts, onRaised, onAddContact }) {
  const [contactId, setContactId] = useContactChoice(contacts);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!contactId) return setError('Please choose your name from the list');
    if (!title.trim()) return setError('Please say what the problem is');
    setBusy(true);
    try {
      const t = await api.portalRaise({ contactId: Number(contactId), title, description, priority });
      setTitle(''); setDescription(''); setPriority('MEDIUM');
      onRaised(t);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const me = contacts.find(c => String(c.id) === contactId);

  return (
    <form className="pt-card" onSubmit={submit}>
      <h1 className="pt-h1">Raise a ticket</h1>
      <p className="kb-sub">Tell IT what is wrong. Someone will pick it up and call you if they need more.</p>

      <div className="pt-fields">
        <label className="tk-field">Reported by
          <select className="select" value={contactId} onChange={e => setContactId(e.target.value)}>
            <option value="">Choose your name...</option>
            {contacts.map(c => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ''}</option>)}
          </select>
          <span className="pt-help">
            {me ? <>IT will call you on {me.mobile}.</> : <>Not on the list? <button type="button" className="lv-clear" onClick={onAddContact}>Add yourself under Contacts</button></>}
          </span>
        </label>
        <label className="tk-field">Department
          <input className="input" value={dept} disabled />
        </label>
      </div>

      <label className="tk-field">What is the problem?
        <input className="input" value={title} maxLength={150} onChange={e => setTitle(e.target.value)}
          placeholder="For example: Till 2 printer not printing receipts" />
      </label>

      <label className="tk-field">More detail <span className="pt-opt">(optional)</span>
        <textarea className="textarea" rows={4} value={description} onChange={e => setDescription(e.target.value)}
          placeholder="What happened, since when, any error message on screen" />
      </label>

      <div className="tk-field">How urgent is it?
        <div className="pt-urgency" role="radiogroup">
          {URGENCY.map(u => (
            <button key={u.id} type="button" role="radio" aria-checked={priority === u.id}
              className={`pt-urg pt-urg-${u.id.toLowerCase()} ${priority === u.id ? 'on' : ''}`} onClick={() => setPriority(u.id)}>
              <strong>{u.label}</strong><span>{u.hint}</span>
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error-text">{error}</div>}
      <div className="pt-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Sending...' : 'Send to IT'}</button>
      </div>
    </form>
  );
}

function TicketList({ tickets, onOpen }) {
  const [show, setShow] = useState('all');
  const rows = useMemo(
    () => tickets.filter(t => show === 'all' || (show === 'open' ? t.status !== 'DONE' : t.status === 'DONE')),
    [tickets, show]);

  return (
    <div className="pt-card">
      <div className="pt-head">
        <h1 className="pt-h1">Our tickets</h1>
        <select className="select pt-show" value={show} onChange={e => setShow(e.target.value)} aria-label="Show">
          <option value="open">Open</option>
          <option value="done">Done</option>
          <option value="all">All</option>
        </select>
      </div>
      {rows.length === 0 && <p className="empty-state">No tickets here.</p>}
      <ul className="pt-list">
        {rows.map(t => (
          <li key={t.id}>
            <button type="button" className="pt-row" onClick={() => onOpen(t.id)}>
              <div className="pt-row-main">
                <div className="lv-title">{t.title}</div>
                <div className="lv-meta">#{t.id} · {when(t.createdAt)} · by {t.reportedBy || t.contact?.name || '-'}
                  {t._count?.comments ? ` · ${t._count.comments} comment${t._count.comments === 1 ? '' : 's'}` : ''}</div>
              </div>
              <div className="pt-row-side">
                <span className={`lv-tag lv-st-${t.status.toLowerCase()}`}>{STATUS_LABEL[t.status]}</span>
                <span className="pt-who">{t.assignedTo ? `With ${t.assignedTo.name}` : 'Not picked up yet'}</span>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TicketDetail({ id, contacts, onClose }) {
  const [t, setT] = useState(null);
  const [contactId, setContactId] = useContactChoice(contacts);
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.portalTicket(id).then(x => x && setT(x)).catch(e => setError(e.message));
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function send(e) {
    e.preventDefault();
    setError('');
    if (!contactId) return setError('Please choose your name first');
    if (!body.trim()) return;
    setBusy(true);
    try {
      await api.portalComment(id, body, Number(contactId));
      setBody('');
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal pt-modal" onClick={e => e.stopPropagation()}>
        {!t ? <div className="loading">Loading...</div> : (
          <>
            <div className="pt-head">
              <div>
                <div className="lv-meta">#{t.id} · raised {when(t.createdAt)} by {t.reportedBy || '-'}</div>
                <h2 className="pt-h1">{t.title}</h2>
              </div>
              <button type="button" className="kb-iconbtn" onClick={onClose} aria-label="Close">✕</button>
            </div>
            <div className="pt-facts">
              <span className={`lv-tag lv-st-${t.status.toLowerCase()}`}>{STATUS_LABEL[t.status]}</span>
              <span className={`lv-tag kb-prio-${t.priority.toLowerCase()}`}>{PRIORITY_LABEL[t.priority]}</span>
              <span className="pt-who">{t.assignedTo ? `With ${t.assignedTo.name}` : 'Not picked up yet'}</span>
              {t.dueDate && t.status !== 'DONE' && (
                <span className="pt-who">Target {new Date(t.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</span>
              )}
            </div>
            {t.description && <p className="pt-desc">{t.description}</p>}
            {t.status === 'DONE' && t.resolution && (
              <div className="pt-resolved"><strong>What IT did:</strong> {t.resolution}</div>
            )}

            <h3 className="pt-h3">History</h3>
            <ul className="pt-history">
              {(t.history || []).map(h => (
                <li key={h.id}>
                  <span className="pt-h-when">{when(h.at)}</span>
                  <span>{h.text}</span>
                </li>
              ))}
            </ul>

            <h3 className="pt-h3">Comments</h3>
            {t.comments.length === 0 && <p className="empty-state">No comments yet.</p>}
            <ul className="pt-comments">
              {t.comments.map(c => (
                <li key={c.id} className={c.author.role === 'PORTAL' ? 'pt-c-us' : 'pt-c-it'}>
                  <div className="lv-meta">{c.author.role === 'PORTAL' ? 'Us' : `${c.author.name}, IT`} · {when(c.createdAt)}</div>
                  <div>{c.body}</div>
                </li>
              ))}
            </ul>

            <form className="pt-reply" onSubmit={send}>
              <select className="select" value={contactId} onChange={e => setContactId(e.target.value)} aria-label="Your name">
                <option value="">Your name...</option>
                {contacts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <textarea className="textarea" rows={2} value={body} onChange={e => setBody(e.target.value)} placeholder="Add a comment for IT" />
              {error && <div className="error-text">{error}</div>}
              <div className="pt-actions">
                <button type="submit" className="btn btn-primary" disabled={busy || !body.trim()}>{busy ? 'Sending...' : 'Add comment'}</button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

const EMPTY = { name: '', role: '', mobile: '', email: '' };

function Contacts({ contacts, reload }) {
  const [form, setForm] = useState(EMPTY);
  const [editId, setEditId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  async function save(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim() || !form.mobile.trim()) return setError('Name and mobile are required');
    setBusy(true);
    try {
      if (editId) await api.portalUpdateContact(editId, form); else await api.portalAddContact(form);
      setForm(EMPTY); setEditId(null);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(c) {
    if (!confirm(`Remove ${c.name} from the list? Their old tickets keep the name.`)) return;
    try { await api.portalUpdateContact(c.id, { active: false }); reload(); } catch (err) { setError(err.message); }
  }

  function edit(c) {
    setEditId(c.id);
    setForm({ name: c.name || '', role: c.role || '', mobile: c.mobile || '', email: c.email || '' });
  }

  return (
    <div className="pt-card">
      <h1 className="pt-h1">Contacts</h1>
      <p className="kb-sub">The people who can raise tickets for this department. IT uses these numbers to reach you.</p>

      <table className="lv-table pt-table">
        <thead><tr><th>Name</th><th>Role</th><th>Mobile</th><th>Email</th><th /></tr></thead>
        <tbody>
          {contacts.length === 0 && <tr><td colSpan={5} className="lv-empty">No contacts yet. Add the first one below.</td></tr>}
          {contacts.map(c => (
            <tr key={c.id} className={editId === c.id ? 'lv-row-on' : ''}>
              <td><strong>{c.name}</strong></td>
              <td>{c.role || <span className="lv-muted">-</span>}</td>
              <td>{c.mobile}</td>
              <td>{c.email || <span className="lv-muted">-</span>}</td>
              <td className="pt-row-btns">
                <button type="button" className="lv-clear" onClick={() => edit(c)}>Edit</button>
                <button type="button" className="lv-clear pt-danger" onClick={() => remove(c)}>Remove</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <form className="pt-add" onSubmit={save}>
        <h3 className="pt-h3">{editId ? 'Edit contact' : 'Add a contact'}</h3>
        <div className="pt-add-grid">
          <label className="tk-field">Name<input className="input" value={form.name} onChange={set('name')} /></label>
          <label className="tk-field">Role<input className="input" value={form.role} onChange={set('role')} placeholder="Assistant manager" /></label>
          <label className="tk-field">Mobile<input className="input" value={form.mobile} onChange={set('mobile')} placeholder="05x xxx xxxx" /></label>
          <label className="tk-field">Email <span className="pt-opt">(optional)</span><input className="input" type="email" value={form.email} onChange={set('email')} /></label>
        </div>
        {error && <div className="error-text">{error}</div>}
        <div className="pt-actions">
          {editId && <button type="button" className="btn btn-ghost" onClick={() => { setEditId(null); setForm(EMPTY); }}>Cancel</button>}
          <button type="submit" className="btn btn-primary" disabled={busy}>{editId ? 'Save' : 'Add contact'}</button>
        </div>
      </form>
    </div>
  );
}
