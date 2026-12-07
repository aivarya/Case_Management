import React, { useState, useEffect } from 'react';
import { api } from '../api';
import RotationPanel from '../components/RotationPanel';

export default function AdminPanel() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'AGENT' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [me, setMe] = useState(null);
  const [edit, setEdit] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => { api.me?.().then(u => setMe(u?.id)).catch(() => {}); }, []);

  useEffect(() => { loadUsers(); }, []);

  async function loadUsers() {
    try {
      const data = await api.getUsers();
      setUsers(data);
    } finally {
      setLoading(false);
    }
  }

  async function handleToggleDisable(user) {
    try {
      await api.toggleDisableUser(user.id);
      loadUsers();
    } catch (err) {
      alert(err.message);
    }
  }

  async function handleDeleteUser(user) {
    if (!window.confirm(`Delete ${user.name}? This cannot be undone.`)) return;
    try {
      await api.deleteUser(user.id);
      loadUsers();
    } catch (err) {
      alert(err.message);
    }
  }

  function startEdit(u) {
    setNotice('');
    setEdit({ id: u.id, name: u.name, email: u.email, role: u.role, password: '' });
    setEditError('');
  }

  async function handleSaveEdit() {
    const u = users.find(x => x.id === edit.id);
    const data = {};
    if (edit.name.trim() !== u.name) data.name = edit.name;
    if (edit.email.trim().toLowerCase() !== u.email.toLowerCase()) data.email = edit.email;
    if (edit.role !== u.role) data.role = edit.role;
    if (edit.password) data.password = edit.password;
    if (!Object.keys(data).length) { setEdit(null); return; }
    setEditSaving(true);
    setEditError('');
    try {
      await api.updateUser(edit.id, data);
      const what = [data.name || data.email ? 'details' : null, data.role ? 'role' : null, data.password ? 'password' : null].filter(Boolean).join(', ');
      setNotice(`${edit.name.trim()}: ${what} updated${(data.role || data.password) && edit.id !== me ? '. They have been signed out and must log in again.' : ''}`);
      setEdit(null);
      loadUsers();
    } catch (err) {
      setEditError(err.message);
    } finally {
      setEditSaving(false);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    if (!form.name || !form.email || !form.password) return setError('All fields are required');
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await api.createUser(form);
      setForm({ name: '', email: '', password: '', role: 'AGENT' });
      setSuccess(`User ${form.name} created successfully`);
      loadUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Admin Panel</h1>
      </div>

      <div className="admin-grid">
        <div className="admin-section">
          <h2>Team Members</h2>
          {notice && <p className="success-text">{notice}</p>}
          {loading ? <div className="loading">Loading...</div> : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(u => edit && edit.id === u.id ? (
                  <tr key={u.id}>
                    <td><input className="input" value={edit.name} onChange={e => setEdit(x => ({ ...x, name: e.target.value }))} /></td>
                    <td><input type="email" className="input" value={edit.email} onChange={e => setEdit(x => ({ ...x, email: e.target.value }))} /></td>
                    <td>
                      <select className="select" value={edit.role} disabled={u.id === me}
                        title={u.id === me ? 'You cannot change your own role' : ''}
                        onChange={e => setEdit(x => ({ ...x, role: e.target.value }))}>
                        <option value="AGENT">Agent</option>
                        <option value="ADMIN">Admin</option>
                      </select>
                    </td>
                    <td colSpan={2}>
                      <input type="password" className="input" autoComplete="new-password" value={edit.password}
                        placeholder="New password (leave blank to keep)"
                        onChange={e => setEdit(x => ({ ...x, password: e.target.value }))} />
                      {editError && <p className="error-text" style={{ margin: '0.25rem 0 0' }}>{editError}</p>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button className="btn btn-primary btn-sm" onClick={handleSaveEdit} disabled={editSaving}>
                          {editSaving ? 'Saving...' : 'Save'}
                        </button>
                        <button className="btn btn-ghost btn-sm" onClick={() => setEdit(null)} disabled={editSaving}>Cancel</button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={u.id} style={{ opacity: u.disabled ? 0.5 : 1 }}>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td><span className={`role-badge role-${u.role.toLowerCase()}`}>{u.role}</span></td>
                    <td><span className={`role-badge ${u.disabled ? 'role-disabled' : 'role-active'}`}>{u.disabled ? 'Disabled' : 'Active'}</span></td>
                    <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => startEdit(u)} disabled={!!edit}>Edit</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => handleToggleDisable(u)}>
                          {u.disabled ? 'Enable' : 'Disable'}
                        </button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDeleteUser(u)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="admin-section">
          <h2>Add Team Member</h2>
          <form onSubmit={handleCreateUser}>
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <input className="input" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="Jane Smith" />
            </div>
            <div className="form-group">
              <label className="form-label">Email</label>
              <input type="email" className="input" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="jane@company.com" />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input type="password" className="input" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} placeholder="Temporary password" />
            </div>
            <div className="form-group">
              <label className="form-label">Role</label>
              <select className="select" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
                <option value="AGENT">Agent</option>
                <option value="ADMIN">Admin</option>
              </select>
            </div>
            {error && <p className="error-text">{error}</p>}
            {success && <p className="success-text">{success}</p>}
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </form>
        </div>

        <RotationPanel />
      </div>
    </div>
  );
}
