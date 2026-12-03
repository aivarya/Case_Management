import { useEffect, useState } from 'react';
import { api } from '../api';

// Department dropdown plus Reported By. When the department has contacts, Reported By is a
// dropdown of them, with "Someone else" for a free-text name; otherwise it is plain text.
// form needs departmentId, contactId and reportedBy.
export default function DeptFields({ form, setForm, required = false }) {
  const [depts, setDepts] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [typing, setTyping] = useState(false);

  useEffect(() => { api.getDepartments().then(setDepts).catch(() => {}); }, []);

  useEffect(() => {
    if (!form.departmentId) { setContacts([]); return; }
    api.getDepartmentContacts(form.departmentId).then(setContacts).catch(() => setContacts([]));
  }, [form.departmentId]);

  // Old tickets carry a typed name with no contact: show it as "Someone else".
  useEffect(() => {
    setTyping(!form.contactId && !!form.reportedBy);
  }, [form.departmentId]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = depts.find(d => String(d.id) === String(form.departmentId));
  const choices = depts.filter(d => d.active || String(d.id) === String(form.departmentId));

  const pickDept = id => setForm(f => ({ ...f, departmentId: id, contactId: '' }));
  const pickContact = v => {
    if (v === '__other') { setTyping(true); setForm(f => ({ ...f, contactId: '' })); return; }
    setTyping(false);
    const c = contacts.find(x => String(x.id) === v);
    setForm(f => ({ ...f, contactId: v, reportedBy: c ? c.name : '' }));
  };

  return (
    <>
      <label className="tk-field">Department{required ? ' *' : ''}
        <select className="select" value={form.departmentId || ''} onChange={e => pickDept(e.target.value)}>
          <option value="">{depts.length ? 'Choose a department' : 'Loading...'}</option>
          {choices.map(d => <option key={d.id} value={d.id}>{d.name}{d.active ? '' : ' (hidden)'}</option>)}
        </select>
      </label>
      <label className="tk-field">Reported By
        {contacts.length > 0 && !typing ? (
          <select className="select" value={form.contactId || ''} onChange={e => pickContact(e.target.value)}>
            <option value="">Choose a contact{current ? ` at ${current.name}` : ''}</option>
            {contacts.map(c => <option key={c.id} value={c.id}>{c.name}{c.role ? ` (${c.role})` : ''}</option>)}
            <option value="__other">Someone else (type a name)</option>
          </select>
        ) : (
          <span className="dept-typed">
            <input className="input" value={form.reportedBy || ''} placeholder="End user who reported it"
              onChange={e => setForm(f => ({ ...f, contactId: '', reportedBy: e.target.value }))} />
            {contacts.length > 0 && (
              <button type="button" className="dept-switch" onClick={() => { setTyping(false); setForm(f => ({ ...f, reportedBy: '' })); }}>
                Pick from {current?.name || 'department'} contacts
              </button>
            )}
          </span>
        )}
      </label>
    </>
  );
}
