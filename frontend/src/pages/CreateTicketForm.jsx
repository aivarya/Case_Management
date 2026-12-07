import React, { useState, useEffect } from 'react';
import { api } from '../api';
import SmartTextarea from '../components/SmartTextarea';
import { CHANNELS } from '../worktime';
import DeptFields from '../components/DeptFields';
import SectionField, { withAssignee } from '../components/SectionField';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const cap = s => s.charAt(0) + s.slice(1).toLowerCase();

export default function CreateTicketForm({ onClose, onCreated }) {
  const [form, setForm] = useState({ title: '', description: '', departmentId: '', deptSectionId: '', contactId: '', channel: '', reportedBy: '', priority: 'MEDIUM', dueDate: '', assignedToId: '', section: '' });
  const [users, setUsers] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => { api.getUsers().then(setUsers).catch(() => {}); }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.title.trim()) return setError('Title is required');
    if (!form.departmentId) return setError('Department is required');
    setSaving(true);
    setError('');
    try {
      await api.createTicket({
        ...form,
        channel: form.channel || null,
        departmentId: form.departmentId || null,
        deptSectionId: form.deptSectionId || null,
        contactId: form.contactId || null,
        assignedToId: form.assignedToId || null,
        section: form.section || null,
        dueDate: form.dueDate || null,
      });
      onCreated();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  const assignee = users.find(u => String(u.id) === String(form.assignedToId))?.name;

  return (
    <div className="modal-overlay">
      <form className="modal tk" role="dialog" aria-label="New ticket" onSubmit={handleSubmit}>
        <header className="tk-head">
          <span className="tk-id">New</span>
          <h1 className="tk-title">{form.title.trim() || 'New Ticket'}</h1>
          <span className="tk-pill">To do</span>
          <button type="button" className="tk-close" aria-label="Close" onClick={onClose}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>

        <div className="tk-body">
          <div className="tk-main">
            <label className="tk-field tk-wide">Title *
              <input className="input" value={form.title} autoFocus placeholder="Brief description of the issue"
                onChange={e => set('title', e.target.value)} />
            </label>

            <div className="tk-grid">
              <label className="tk-field">Reporting Channel
                <select className="select" value={form.channel} onChange={e => set('channel', e.target.value)}>
                  <option value="">Not set</option>
                  {CHANNELS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
              <DeptFields form={form} setForm={setForm} required />
              <label className="tk-field">Priority
                <select className="select" value={form.priority} onChange={e => set('priority', e.target.value)}>
                  {PRIORITIES.map(p => <option key={p} value={p}>{cap(p)}</option>)}
                </select>
              </label>
              <label className="tk-field">Assigned to
                <select className="select" value={form.assignedToId} onChange={e => setForm(f => withAssignee(f, e.target.value, users))}>
                  <option value="">Unassigned</option>
                  {users.filter(u => !u.disabled).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <SectionField form={form} setForm={setForm} users={users} />
              <label className="tk-field">Due date
                <input type="date" className="input" value={form.dueDate} onChange={e => set('dueDate', e.target.value)} />
              </label>
            </div>

            <div className="tk-field tk-wide">Description
              <SmartTextarea rows={5} value={form.description} onChange={val => set('description', val)}
                placeholder="Details, steps to reproduce, etc." />
            </div>

            {error && <p className="error-text">{error}</p>}

            <div className="modal-actions">
              <button className="btn btn-primary" type="submit" disabled={saving}>{saving ? 'Creating...' : 'Create Ticket'}</button>
              <button className="btn btn-ghost" type="button" onClick={onClose}>Cancel</button>
            </div>
          </div>

          <aside className="tk-side" aria-label="Time on this ticket">
            <h2>Time on this ticket</h2>
            <div className="tk-stats">
              <div className="tk-stat tk-stat-green"><div>Hands-on</div><b>0m</b><small>counts to {assignee || 'the assignee'}'s hours</small></div>
              <div className="tk-stat tk-stat-indigo"><div>Waiting</div><b>0m</b><small>not counted as work</small></div>
              <div className="tk-stat tk-stat-grey"><div>Total open</div><b>0m</b><small>starts when created</small></div>
            </div>
            <h3>Work sessions</h3>
            <p className="tk-sub">None yet. Once the ticket is created, open it and press Start to begin timing.</p>
            <p className="tk-note">One timer per person: starting another ticket pauses this one as Interrupted. Waiting time is not counted as work. Time added by hand is allowed but flagged on the Time tab.</p>
          </aside>
        </div>
      </form>
    </div>
  );
}
