import { useEffect, useState } from 'react';
import { api } from '../api';

const EMPTY_LOGIN = { username: '', password: '', ownerName: '', ownerRole: '', ownerMobile: '', ownerEmail: '' };
const EMPTY_CONTACT = { name: '', role: '', mobile: '', email: '' };

function LoginForm({ dept, onDone, onCancel }) {
  const [form, setForm] = useState({ ...EMPTY_LOGIN, username: dept.name.toLowerCase().replace(/[^a-z0-9]+/g, '') });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const submit = async e => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.createPortalLogin(dept.id, form);
      onDone(`Login "${form.username.toLowerCase()}" created for ${dept.name}. Share the password with ${form.ownerName}.`);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  return (
    <form className="eu-form" onSubmit={submit}>
      <div className="eu-form-title">Portal login for {dept.name}</div>
      <div className="pt-add-grid">
        <label className="form-group"><span className="form-label">Username *</span>
          <input className="input" value={form.username} onChange={e => set('username', e.target.value)} /></label>
        <label className="form-group"><span className="form-label">Password * (6+ characters)</span>
          <input className="input" type="text" value={form.password} onChange={e => set('password', e.target.value)} /></label>
        <label className="form-group"><span className="form-label">Owner name *</span>
          <input className="input" value={form.ownerName} placeholder="Division head" onChange={e => set('ownerName', e.target.value)} /></label>
        <label className="form-group"><span className="form-label">Owner role</span>
          <input className="input" value={form.ownerRole} placeholder="Store Manager" onChange={e => set('ownerRole', e.target.value)} /></label>
        <label className="form-group"><span className="form-label">Owner mobile *</span>
          <input className="input" value={form.ownerMobile} onChange={e => set('ownerMobile', e.target.value)} /></label>
        <label className="form-group"><span className="form-label">Owner email</span>
          <input className="input" type="email" value={form.ownerEmail} onChange={e => set('ownerEmail', e.target.value)} /></label>
      </div>
      <p className="eu-note">The owner is added as the department's first contact.</p>
      {error && <p className="error-text">{error}</p>}
      <div className="pt-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        <button className="btn btn-primary" disabled={saving}>{saving ? 'Creating...' : 'Create login'}</button>
      </div>
    </form>
  );
}

function ContactsPanel({ dept }) {
  const [contacts, setContacts] = useState(null);
  const [form, setForm] = useState(EMPTY_CONTACT);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const load = () => api.getDepartmentContacts(dept.id).then(setContacts).catch(e => setError(e.message));
  useEffect(() => { load(); }, [dept.id]);

  const add = async e => {
    e.preventDefault();
    setError('');
    try {
      await api.addDepartmentContact(dept.id, form);
      setForm(EMPTY_CONTACT);
      setAdding(false);
      load();
    } catch (err) { setError(err.message); }
  };

  if (!contacts) return <div className="eu-contacts"><span className="lv-muted">Loading contacts...</span></div>;
  return (
    <div className="eu-contacts">
      {contacts.length === 0 && <p className="lv-muted">No contacts yet.</p>}
      {contacts.length > 0 && (
        <table className="data-table pt-table">
          <thead><tr><th>Name</th><th>Role</th><th>Mobile</th><th>Email</th></tr></thead>
          <tbody>
            {contacts.map(c => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>{c.role || <span className="lv-muted">-</span>}</td>
                <td><a href={`tel:${c.mobile}`}>{c.mobile}</a></td>
                <td>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : <span className="lv-muted">-</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding ? (
        <form className="pt-add" onSubmit={add}>
          <div className="pt-add-grid">
            <input className="input" placeholder="Name *" value={form.name} onChange={e => set('name', e.target.value)} />
            <input className="input" placeholder="Role" value={form.role} onChange={e => set('role', e.target.value)} />
            <input className="input" placeholder="Mobile *" value={form.mobile} onChange={e => set('mobile', e.target.value)} />
            <input className="input" placeholder="Email" type="email" value={form.email} onChange={e => set('email', e.target.value)} />
          </div>
          {error && <p className="error-text">{error}</p>}
          <div className="pt-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAdding(false)}>Cancel</button>
            <button className="btn btn-primary btn-sm">Add contact</button>
          </div>
        </form>
      ) : (
        <button className="btn btn-ghost btn-sm" onClick={() => setAdding(true)}>+ Add contact</button>
      )}
    </div>
  );
}

// Section master: each section and the departments that may use it. Click a department chip to add or remove it.
function SectionsPanel({ depts, onChanged }) {
  const [sections, setSections] = useState(null);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');

  const load = () => api.getSections().then(setSections).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  const run = async fn => {
    setError('');
    try { await fn(); load(); onChanged(); } catch (err) { setError(err.message); }
  };
  const toggleDept = (s, deptId) => {
    const ids = s.departmentIds.includes(deptId) ? s.departmentIds.filter(x => x !== deptId) : [...s.departmentIds, deptId];
    run(() => api.updateSection(s.id, { departmentIds: ids }));
  };
  const add = e => {
    e.preventDefault();
    const name = newName.trim();
    if (name) run(() => api.createSection(name)).then(() => setNewName(''));
  };

  if (!sections) return <p className="lv-muted">{error || 'Loading sections...'}</p>;
  const nameOf = id => depts.find(d => d.id === id)?.name || '?';
  return (
    <div className="eu-list">
      <form className="eu-newdept" onSubmit={add}>
        <input className="input" placeholder="New section" value={newName} onChange={e => setNewName(e.target.value)} />
        <button className="btn btn-primary">Add section</button>
      </form>
      {error && <p className="error-text">{error}</p>}
      {sections.map(s => (
        <div key={s.id} className={`eu-card${s.active ? '' : ' eu-off'}`}>
          <div className="eu-row">
            <div className="eu-main">
              <div className="eu-name">{s.name}{!s.active && <span className="eu-tag">Hidden</span>}</div>
              <div className="eu-meta">
                {s.departmentIds.length ? s.departmentIds.map(nameOf).sort().join(', ') : 'Not used by any department'}
                {' · '}{s._count.tickets} ticket{s._count.tickets === 1 ? '' : 's'}
              </div>
            </div>
            <div className="eu-btns">
              <button className="btn btn-ghost btn-sm" onClick={() => setEditing(editing === s.id ? null : s.id)}>
                {editing === s.id ? 'Done' : 'Departments'}
              </button>
              <button className="btn btn-ghost btn-sm" title={s.active ? 'Hide from the Dept section dropdown' : 'Show in the Dept section dropdown'}
                onClick={() => run(() => api.updateSection(s.id, { active: !s.active }))}>
                {s.active ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          {editing === s.id && (
            <div className="eu-reset" style={{ flexWrap: 'wrap' }}>
              {depts.map(d => {
                const on = s.departmentIds.includes(d.id);
                return (
                  <button key={d.id} type="button" className="chip"
                    style={on ? { background: 'var(--primary)', color: '#fff', borderColor: 'var(--primary)' } : undefined}
                    onClick={() => toggleDept(s, d.id)}>{d.name}</button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export default function EndUsers() {
  const [depts, setDepts] = useState(null);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [tab, setTab] = useState('depts');
  const [newDept, setNewDept] = useState('');
  const [creatingFor, setCreatingFor] = useState(null);
  const [openContacts, setOpenContacts] = useState(null);
  const [resetFor, setResetFor] = useState(null);
  const [resetPw, setResetPw] = useState('');

  const load = () => api.getDepartments().then(setDepts).catch(e => setError(e.message));
  useEffect(() => { load(); }, []);

  const run = async (fn, message) => {
    setError(''); setFlash('');
    try { await fn(); if (message) setFlash(message); load(); }
    catch (err) { setError(err.message); }
  };

  const addDept = e => {
    e.preventDefault();
    const name = newDept.trim();
    if (!name) return;
    run(() => api.createDepartment(name), `${name} added. Give it sections on the Sections tab.`).then(() => setNewDept(''));
  };

  const doReset = (login, dept) => {
    if (resetPw.length < 6) return setError('Password must be at least 6 characters');
    run(() => api.updatePortalLogin(login.id, { password: resetPw }), `Password reset for ${dept.name}. Share the new one with ${login.name}.`)
      .then(() => { setResetFor(null); setResetPw(''); });
  };

  if (!depts) return <div className="page"><div className="loading">{error || 'Loading...'}</div></div>;

  const withLogin = depts.filter(d => d.logins.length).length;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>End users</h1>
          <p className="eu-sub">One shared portal login per department or outlet. {withLogin} of {depts.length} departments have one.</p>
        </div>
        {tab === 'depts' && (
          <form className="eu-newdept" onSubmit={addDept}>
            <input className="input" placeholder="New department or outlet" value={newDept} onChange={e => setNewDept(e.target.value)} />
            <button className="btn btn-primary">Add department</button>
          </form>
        )}
      </div>

      <div className="inv-tabs" style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: '1rem' }}>
        <button className="inv-tab" style={tab === 'depts' ? { color: 'var(--primary)', borderBottomColor: 'var(--primary)' } : undefined} onClick={() => setTab('depts')}>Departments</button>
        <button className="inv-tab" style={tab === 'sections' ? { color: 'var(--primary)', borderBottomColor: 'var(--primary)' } : undefined} onClick={() => setTab('sections')}>Sections</button>
      </div>

      {flash && <div className="pt-flash">{flash}</div>}
      {error && <p className="error-text">{error}</p>}

      {tab === 'sections' ? <SectionsPanel depts={depts} onChanged={load} /> : (
      <div className="eu-list">
        {depts.map(d => {
          const login = d.logins[0];
          return (
            <div key={d.id} className={`eu-card${d.active ? '' : ' eu-off'}`}>
              <div className="eu-row">
                <div className="eu-main">
                  <div className="eu-name">
                    {d.code && <span className="eu-tag">{d.code}</span>}{' '}{d.name}
                    {!d.active && <span className="eu-tag">Hidden</span>}
                  </div>
                  <div className="eu-meta">
                    {d._count.contacts} contact{d._count.contacts === 1 ? '' : 's'} · {d._count.tickets} ticket{d._count.tickets === 1 ? '' : 's'}
                  </div>
                  <div className="eu-meta">
                    Sections: {d.sections.filter(s => s.active).map(s => s.name).join(', ') || 'none'}
                  </div>
                </div>
                <div className="eu-login">
                  {login ? (
                    <>
                      <div><span className="eu-user">{login.email}</span>{login.disabled && <span className="eu-tag eu-tag-red">Disabled</span>}</div>
                      <div className="eu-meta">Owner: {login.name}{login.ownerMobile ? ` · ${login.ownerMobile}` : ''}</div>
                    </>
                  ) : <span className="lv-muted">No portal login (back office)</span>}
                </div>
                <div className="eu-btns">
                  <button className="btn btn-ghost btn-sm" onClick={() => setOpenContacts(openContacts === d.id ? null : d.id)}>
                    {openContacts === d.id ? 'Hide contacts' : 'Contacts'}
                  </button>
                  {login ? (
                    <>
                      <button className="btn btn-ghost btn-sm" onClick={() => { setResetFor(resetFor === login.id ? null : login.id); setResetPw(''); }}>Reset password</button>
                      <button className={`btn btn-sm ${login.disabled ? 'btn-ghost' : 'btn-danger'}`}
                        onClick={() => run(() => api.updatePortalLogin(login.id, { disabled: !login.disabled }),
                          `${d.name} login ${login.disabled ? 'enabled' : 'disabled'}.`)}>
                        {login.disabled ? 'Enable' : 'Disable'}
                      </button>
                    </>
                  ) : d.active && (
                    <button className="btn btn-primary btn-sm" onClick={() => setCreatingFor(creatingFor === d.id ? null : d.id)}>Create login</button>
                  )}
                  <button className="btn btn-ghost btn-sm" title={d.active ? 'Hide from the Department dropdown' : 'Show in the Department dropdown'}
                    onClick={() => run(() => api.updateDepartment(d.id, { active: !d.active }))}>
                    {d.active ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {login && resetFor === login.id && (
                <div className="eu-reset">
                  <input className="input" type="text" placeholder="New password (6+ characters)" value={resetPw} onChange={e => setResetPw(e.target.value)} />
                  <button className="btn btn-primary btn-sm" onClick={() => doReset(login, d)}>Set password</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setResetFor(null)}>Cancel</button>
                </div>
              )}
              {creatingFor === d.id && !login && (
                <LoginForm dept={d} onCancel={() => setCreatingFor(null)}
                  onDone={msg => { setCreatingFor(null); setFlash(msg); load(); }} />
              )}
              {openContacts === d.id && <ContactsPanel dept={d} />}
            </div>
          );
        })}
        {depts.length === 0 && <p className="lv-muted">No departments yet. Add the first one above.</p>}
      </div>
      )}
    </div>
  );
}
