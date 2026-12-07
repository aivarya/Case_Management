import { useState, useEffect } from 'react';
import { api } from '../api';
import CommentThread from './CommentThread';
import SmartTextarea from './SmartTextarea';
import { CHANNELS, channelLabel, PAUSE_REASONS, WAIT_REASONS, fmtDur, fmtClock, dubaiTime, dubaiDate } from '../worktime';
import { useAuth } from '../App';
import DeptFields from './DeptFields';
import { deptLabel } from '../dept';
import SectionField, { withAssignee } from './SectionField';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];
const cap = s => s.charAt(0) + s.slice(1).toLowerCase().replace('_', ' ');

const SCALE_OPTIONS = [
  { value: 'ok', label: 'Synced to all scales' },
  { value: 'pushed', label: 'Pushed manually, now OK' },
  { value: 'failed', label: 'Push failed' },
];

const when = iso => `${dubaiDate(iso)} ${dubaiTime(iso)}`;

// Work sessions list, newest first, built from the ticket's time entries.
function sessions(ticket) {
  const out = [{ at: ticket.createdAt, text: `Opened${ticket.channel ? ` by ${channelLabel(ticket.channel).toLowerCase()}` : ''}`, dot: 'grey' }];
  let worked = false;
  for (const e of ticket.timeEntries || []) {
    if (e.kind === 'WORK' && e.manual) {
      const sec = (new Date(e.endedAt) - new Date(e.startedAt)) / 1000;
      out.push({ at: e.endedAt, text: `${fmtDur(sec)} added: ${e.note}`, dot: 'amber', manual: true });
    } else if (e.kind === 'WORK') {
      out.push({ at: e.startedAt, text: `${worked ? 'Resumed' : 'Started'}${e.user ? ` by ${e.user.name}` : ''}`, dot: 'green' });
      worked = true;
    } else {
      out.push({ at: e.startedAt, text: `Paused: ${(e.reason || '').toLowerCase()}`, dot: WAIT_REASONS.includes(e.reason) ? 'indigo' : 'grey' });
    }
  }
  if (ticket.status === 'DONE') out.push({ at: ticket.updatedAt, text: 'Finished', dot: 'teal' });
  return out.sort((a, b) => new Date(b.at) - new Date(a.at));
}

// PC Health tickets carry a structured description (see backend/routes/pchealth.js).
// Shown as a card: PC header, report line, numbered issues with their action, closing step.
function PcDescription({ text }) {
  const lines = text.split('\n');
  const close = lines.findIndex(l => l.startsWith('Before closing'));
  const body = close >= 0 ? lines.slice(0, close) : lines;
  const tail = close >= 0 ? lines.slice(close) : [];
  return (
    <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, padding: '0.9rem 1rem', background: '#fafafa', fontSize: '0.9rem', lineHeight: 1.5 }}>
      {body.map((l, i) => {
        if (!l.trim()) return <div key={i} style={{ height: '0.5rem' }} />;
        if (i === 0) return <div key={i} style={{ fontWeight: 700 }}>{l}</div>;
        if (i === 1) return <div key={i} style={{ color: '#6b7280', fontSize: '0.85rem' }}>{l}</div>;
        if (/^\d+\.\s/.test(l)) return <div key={i} style={{ fontWeight: 600, marginTop: '0.35rem' }}>{l}</div>;
        const m = l.trim().match(/^(PC reported|To do):\s*(.*)$/);
        if (m) return (
          <div key={i} style={{ paddingLeft: '1.25rem', color: m[1] === 'To do' ? '#111827' : '#4b5563' }}>
            <span style={{ color: '#6b7280' }}>{m[1]}:</span> {m[2]}
          </div>
        );
        return <div key={i} style={{ paddingLeft: l.startsWith(' ') ? '1.25rem' : 0 }}>{l.trim()}</div>;
      })}
      {tail.length > 0 && (
        <div style={{ marginTop: '0.75rem', padding: '0.6rem 0.75rem', borderRadius: 6, background: '#ecfdf5', color: '#065f46' }}>
          {tail.map((l, i) => l.trim().startsWith('Start-ScheduledTask')
            ? <code key={i} style={{ display: 'block', margin: '0.25rem 0', fontSize: '0.8rem' }}>{l.trim()}</code>
            : <div key={i} style={i === 0 ? { fontWeight: 600 } : undefined}>{l.trim()}</div>)}
        </div>
      )}
    </div>
  );
}

export default function TicketModal({ ticketId, onClose, onUpdated }) {
  const [ticket, setTicket] = useState(null);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [timerError, setTimerError] = useState('');
  const [dueDateReason, setDueDateReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false); // pause reasons shown, timer still running
  const [scale, setScale] = useState({ offline: 0, recipes: '', arabic: '', remarks: '' });
  const [manualOpen, setManualOpen] = useState(false);
  const [manual, setManual] = useState({ minutes: '', note: '' });
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const [handTo, setHandTo] = useState('');
  const [editDesc, setEditDesc] = useState(false);
  const { user: me } = useAuth();

  useEffect(() => {
    if (!ticketId) return;
    loadTicket();
    api.getUsers().then(setUsers).catch(() => {});
  }, [ticketId]);

  const running = ticket?.timer?.state === 'RUNNING';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);

  async function loadTicket() {
    try {
      const t = await api.getTicket(ticketId);
      setTicket(t);
      setLoadedAt(Date.now());
      setNow(Date.now());
      setForm({
        title: t.title,
        description: t.description || '',
        departmentId: t.department?.id || '',
        deptSectionId: t.deptSection?.id || '',
        contactId: t.contact?.id || '',
        channel: t.channel || '',
        reportedBy: t.reportedBy || '',
        priority: t.priority,
        status: t.status,
        resolution: t.resolution || '',
        assignedToId: t.assignedTo?.id || '',
        section: t.section || '',
        dueDate: t.dueDate ? t.dueDate.split('T')[0] : '',
      });
      setDueDateReason('');
    } catch (err) {
      setError('Failed to load ticket');
    }
  }

  async function timerAction(fn, after) {
    setBusy(true); setTimerError('');
    try {
      const res = await fn();
      setPicking(false);
      after && after(res);
      await loadTicket();
      onUpdated && onUpdated();
    } catch (e) { setTimerError(e.message); }
    finally { setBusy(false); }
  }

  function finish() {
    const body = ticket.check?.kind === 'SCALES' ? { checkResult: scale } : { resolution: form.resolution };
    timerAction(() => api.finishTicket(ticket.id, body), res => {
      if (res?.followUpId) window.alert(`Follow-up ticket #${res.followUpId} raised for the problem scales.`);
    });
  }

  async function handleSave() {
    if (form.status === 'DONE' && !form.resolution?.trim()) {
      return setError('Resolution is required when closing a ticket');
    }
    const originalDueDate = ticket.dueDate ? ticket.dueDate.split('T')[0] : '';
    const dueDateChanged = form.dueDate !== originalDueDate;
    // A portal ticket arrives with no due date, so the first one an agent sets needs no reason.
    const firstPortalDue = ticket.channel === 'PORTAL' && !ticket.dueDate;
    if (dueDateChanged && !firstPortalDue && !dueDateReason.trim()) {
      return setError('A reason is required when changing the due date');
    }
    setSaving(true);
    setError('');
    try {
      await api.updateTicket(ticketId, {
        ...form,
        channel: form.channel || null,
        departmentId: form.departmentId || null,
        deptSectionId: form.deptSectionId || null,
        contactId: form.contactId || null,
        assignedToId: form.assignedToId || null,
        section: form.section || null,
        dueDate: form.dueDate || null,
        resolution: form.resolution || null,
        ...(dueDateChanged && { dueDateChangeReason: dueDateReason.trim() }),
      });
      onUpdated && onUpdated();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  // Take or hand over an unassigned ticket straight away, without the rest of the form.
  async function assignNow(userId) {
    if (!userId) return;
    setBusy(true); setError('');
    try {
      await api.updateTicket(ticketId, { assignedToId: Number(userId) });
      setHandTo('');
      await loadTicket();
      onUpdated && onUpdated();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function handleDelete() {
    if (!window.confirm('Delete this ticket? This cannot be undone.')) return;
    setDeleting(true);
    try {
      await api.deleteTicket(ticketId);
      onUpdated && onUpdated();
      onClose();
    } catch (err) {
      setError(err.message);
      setDeleting(false);
    }
  }

  if (!ticketId) return null;

  if (!ticket) {
    return (
      <div className="modal-overlay">
        <div className="modal tk">{error ? <p className="error-text" style={{ padding: 24 }}>{error}</p> : <div className="loading">Loading...</div>}</div>
      </div>
    );
  }

  const timer = ticket.timer || { state: 'IDLE', workSec: 0, waitSec: 0, breakSec: 0, manualSec: 0 };
  const done = ticket.status === 'DONE';
  const paused = timer.state === 'PAUSED';
  const tick = Math.max(0, now - loadedAt) / 1000;
  const workSec = timer.workSec + (running ? tick : 0);
  const waitSec = timer.waitSec + (paused && WAIT_REASONS.includes(timer.reason) ? tick : 0);
  const endAt = done ? new Date(ticket.updatedAt).getTime() : now;
  const totalSec = Math.max(0, (endAt - new Date(ticket.createdAt).getTime()) / 1000);
  const assignee = ticket.assignedTo?.name || 'the assignee';
  const isScales = ticket.check?.kind === 'SCALES';
  const problem = scale.offline > 0 || scale.recipes === 'failed' || scale.arabic === 'failed';

  let mode = done ? 'done' : running ? 'running' : paused ? 'paused' : 'idle';
  const statusPill = done ? 'Done' : paused ? (WAIT_REASONS.includes(timer.reason) ? timer.reason : 'Paused') : running ? 'In progress' : cap(ticket.status);
  const hint = {
    done: 'Finished. Hands-on, waiting and total time are saved to the ticket',
    running: `Timer running since ${timer.since ? when(timer.since) : ''}`,
    paused: WAIT_REASONS.includes(timer.reason)
      ? `Paused since ${when(timer.since)}. Waiting time is not counted as ${assignee}'s work`
      : `Paused (${(timer.reason || '').toLowerCase()}) since ${when(timer.since)}`,
    idle: 'Not started. Press Start when you begin work on this ticket',
  }[mode];

  const lastWait = [...(ticket.timeEntries || [])].reverse().find(e => e.kind === 'WAIT' && WAIT_REASONS.includes(e.reason));
  const waitWhy = lastWait ? `${lastWait.reason.replace('Waiting ', '')}, not counted as work` : 'not counted as work';
  const showReasons = !done && (picking || paused);

  const overdue = ticket.dueDate && !done && new Date(ticket.dueDate).toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10);

  return (
    <div className="modal-overlay">
      <div className="modal tk" role="dialog" aria-label={`Ticket ${ticket.id}`}>
        <header className="tk-head">
          <span className="tk-id">#{ticket.id}</span>
          <h1 className="tk-title">{ticket.title}</h1>
          {ticket.check && <span className="tk-pill tk-pill-check">Recurring check</span>}
          <span className={`tk-pill tk-pill-${mode}`}>{statusPill}</span>
          <button type="button" className="tk-close" aria-label="Close" onClick={onClose}>
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </header>

        <section className={`tk-timer tk-timer-${mode}`} aria-label="Work timer">
          <div className="tk-timer-text">
            <span className="tk-eyebrow">HANDS-ON TIME</span>
            <span className="tk-clock">{fmtClock(workSec)}</span>
            <span className="tk-hint">{hint}</span>
          </div>
          {!done && (
            <div className="tk-timer-btns">
              {running ? (
                <button type="button" className="tk-btn tk-btn-light" disabled={busy} onClick={() => setPicking(p => !p)}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" /><rect x="14" y="5" width="4" height="14" /></svg>Pause
                </button>
              ) : (
                <button type="button" className="tk-btn tk-btn-green" disabled={busy} onClick={() => timerAction(() => api.startTimer(ticket.id))}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z" /></svg>{paused ? 'Resume' : 'Start'}
                </button>
              )}
              <button type="button" className="tk-btn tk-btn-outline" disabled={busy} onClick={finish}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 12l5 5L20 7" /></svg>Finish
              </button>
            </div>
          )}
        </section>

        {showReasons && (
          <section className="tk-reasons" aria-label="Pause reason">
            <span className="tk-reasons-label">Why paused?</span>
            {PAUSE_REASONS.map(r => (
              <button type="button" key={r} disabled={busy || paused}
                className={`tk-reason${timer.reason === r ? ' on' : ''}`}
                onClick={() => timerAction(() => api.pauseTimer(ticket.id, r))}>{r}</button>
            ))}
            {paused && <span className="tk-reasons-note">Resume to change the reason</span>}
          </section>
        )}

        {timerError && (
          <div role="alert" className="tk-alert">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16h.01" /></svg>{timerError}
          </div>
        )}

        <div className="tk-body">
          <div className="tk-main">
            {!ticket.assignedTo && !done && (
              <div className="tk-unassigned" role="status">
                <span>Nobody owns this ticket yet{ticket.channel === 'PORTAL' ? ` (raised in the portal by ${deptLabel(ticket) || 'a department'})` : ''}</span>
                <div className="tk-unassigned-btns">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy || !me} onClick={() => assignNow(me.id)}>Assign to me</button>
                  <select className="select" aria-label="Assign to another agent" value={handTo} disabled={busy}
                    onChange={e => { setHandTo(e.target.value); assignNow(e.target.value); }}>
                    <option value="">Assign to another agent...</option>
                    {users.filter(u => !u.disabled && u.id !== me?.id).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
              </div>
            )}
            <label className="tk-field tk-wide">Title
              <input className="input" value={form.title || ''} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </label>

            <div className="tk-grid">
              {!ticket.checkId ? (
                <>
                  <label className="tk-field">Reporting Channel
                    <select className="select" value={form.channel || ''} onChange={e => setForm(f => ({ ...f, channel: e.target.value }))}>
                      <option value="">Not set</option>
                      {form.channel && !CHANNELS.some(c => c.value === form.channel) && (
                        <option value={form.channel}>{channelLabel(form.channel)}</option>
                      )}
                      {CHANNELS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                    </select>
                  </label>
                  <DeptFields form={form} setForm={setForm} />
                </>
              ) : (
                <div className="tk-info"><span>Recurring check</span>{ticket.check?.name}</div>
              )}
              <label className="tk-field">Priority
                <select className="select" value={form.priority || ''} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                  {PRIORITIES.map(p => <option key={p} value={p}>{cap(p)}</option>)}
                </select>
              </label>
              <label className="tk-field">Status
                <select className="select" value={form.status || ''} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                  {STATUSES.map(s => <option key={s} value={s}>{cap(s)}</option>)}
                </select>
              </label>
              <label className="tk-field">Assigned to
                <select className="select" value={form.assignedToId || ''} onChange={e => setForm(f => withAssignee(f, e.target.value, users, !!ticket.pcId))}>
                  <option value="">Unassigned</option>
                  {users.filter(u => !u.disabled).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <SectionField form={form} setForm={setForm} users={users} free={!!ticket.pcId} />
              <label className="tk-field">Due date
                <input type="date" className="input" value={form.dueDate || ''} onChange={e => setForm(f => ({ ...f, dueDate: e.target.value }))} />
              </label>
            </div>

            <div className="tk-grid">
              {ticket.contact && String(form.contactId) === String(ticket.contact.id) ? (
                <div className="tk-contact">
                  <span className="tk-contact-name">{ticket.contact.name}</span>
                  <span className="tk-contact-role">{[ticket.contact.role, deptLabel(ticket)].filter(Boolean).join(' · ')}</span>
                  <div className="tk-contact-btns">
                    <a className="btn btn-ghost btn-sm" href={`tel:${ticket.contact.mobile}`}>Call {ticket.contact.mobile}</a>
                    {ticket.contact.email && <a className="btn btn-ghost btn-sm" href={`mailto:${ticket.contact.email}?subject=${encodeURIComponent(`Ticket #${ticket.id}: ${ticket.title}`)}`}>Email</a>}
                  </div>
                </div>
              ) : ticket.requestor ? (
                <div className="tk-info"><span>Requestor (old field)</span>{ticket.requestor}</div>
              ) : null}
              <div className="tk-info"><span>Opened</span>{when(ticket.createdAt)}{ticket.createdBy ? ` by ${ticket.createdBy.name}` : ''}</div>
              <div className="tk-info"><span>Due</span>
                <b className={!ticket.dueDate ? 'tk-sub' : overdue ? 'tk-bad' : 'tk-good'}>
                  {ticket.dueDate ? (overdue ? `Overdue since ${dubaiDate(ticket.dueDate)}` : dubaiDate(ticket.dueDate)) : 'No due date'}
                </b>
              </div>
            </div>

            {form.dueDate !== (ticket.dueDate ? ticket.dueDate.split('T')[0] : '') && !(ticket.channel === 'PORTAL' && !ticket.dueDate) && (
              <label className="tk-field tk-wide tk-warn">Reason for due date change *
                <SmartTextarea rows={2} value={dueDateReason} onChange={val => setDueDateReason(val)}
                  placeholder="Why is the due date being changed?"
                  className={`textarea${!dueDateReason.trim() ? ' input-error' : ''}`} />
              </label>
            )}

            {ticket.pcId && !editDesc ? (
              <div className="tk-field tk-wide">
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span>Description</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditDesc(true)}>Edit text</button>
                  {me?.role === 'ADMIN' && (
                    <a href={`/pchealth?pc=${ticket.pcId}`} target="_blank" rel="noreferrer" style={{ marginLeft: 'auto', fontSize: '0.85rem' }}>
                      View PC Health report ↗
                    </a>
                  )}
                </div>
                <PcDescription text={form.description || ''} />
              </div>
            ) : (
              <div className="tk-field tk-wide">Description
                <SmartTextarea rows={ticket.pcId ? 12 : 3} value={form.description || ''} onChange={val => setForm(f => ({ ...f, description: val }))}
                  placeholder="Add a description..." />
              </div>
            )}

            {isScales && !done ? (
              <div className="tk-scale">
                <div className="tk-field">Scales newly offline (from the scale server ping)
                  <div className="stepper">
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setScale(s => ({ ...s, offline: Math.max(0, s.offline - 1) }))}>−</button>
                    <span className={scale.offline ? 'stepper-val bad' : 'stepper-val'}>{scale.offline}</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setScale(s => ({ ...s, offline: s.offline + 1 }))}>+</button>
                  </div>
                </div>
                {[['recipes', 'Recipes'], ['arabic', 'Arabic content']].map(([k, label]) => (
                  <div className="tk-field" key={k}>{label}
                    <div className="chip-row">
                      {SCALE_OPTIONS.map(o => (
                        <button type="button" key={o.value}
                          className={`chip${scale[k] === o.value ? ' chip-on' : ''}${o.value === 'failed' && scale[k] === o.value ? ' chip-bad' : ''}`}
                          onClick={() => setScale(s => ({ ...s, [k]: o.value }))}>{o.label}</button>
                      ))}
                    </div>
                  </div>
                ))}
                <label className="tk-field">Remarks{problem ? ' * (which scales, what you tried)' : ''}
                  <textarea className={`textarea${problem && scale.remarks.trim().length < 10 ? ' input-error' : ''}`} rows={2}
                    value={scale.remarks} onChange={e => setScale(s => ({ ...s, remarks: e.target.value }))} />
                  {problem && <span className="tk-sub">One follow-up ticket will be raised for the problem.</span>}
                </label>
              </div>
            ) : (
              <label className="tk-field tk-wide">
                <span>{ticket.checkId ? 'What did you check and find?' : 'Resolution'}{' '}
                  {!done && !ticket.checkId && <span className="tk-sub">(required to finish: what was the cause and what you did, at least 20 characters)</span>}
                </span>
                <SmartTextarea rows={4} value={form.resolution || ''} onChange={val => setForm(f => ({ ...f, resolution: val }))}
                  placeholder={ticket.checkId ? 'What you checked and what you found' : 'Cause: ... Fix: ...'}
                  className={`textarea${timerError && !done ? ' input-error' : ''}`} />
              </label>
            )}

            {error && <p className="error-text">{error}</p>}

            <div className="modal-actions">
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</button>
              <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>{deleting ? 'Deleting...' : 'Delete Ticket'}</button>
            </div>
          </div>

          <aside className="tk-side" aria-label="Time on this ticket">
            <h2>Time on this ticket</h2>
            <div className="tk-stats">
              <div className="tk-stat tk-stat-green"><div>Hands-on</div><b>{fmtDur(workSec)}</b><small>counts to {assignee}'s hours{timer.manualSec ? `, ${fmtDur(timer.manualSec)} by hand` : ''}</small></div>
              <div className="tk-stat tk-stat-indigo"><div>Waiting</div><b>{fmtDur(waitSec)}</b><small>{waitWhy}</small></div>
              <div className="tk-stat tk-stat-grey"><div>Total open</div><b>{fmtDur(totalSec)}</b><small>opened to {done ? 'closed' : 'now'}</small></div>
            </div>

            <h3>Work sessions</h3>
            <ol className="tk-log">
              {sessions(ticket).map((e, i) => (
                <li key={i}>
                  <span className="tk-log-when">{when(e.at)}</span>
                  <span className={`tk-dot tk-dot-${e.dot}`} />
                  <span className="tk-log-text">{e.text}{e.manual && <span className="tk-badge">entered by hand</span>}</span>
                </li>
              ))}
            </ol>

            {!done && (manualOpen ? (
              <div className="tk-manual">
                <div className="tk-manual-row">
                  <label className="tk-field" style={{ maxWidth: 110 }}>Minutes
                    <input className="input" type="number" min="1" max="600" value={manual.minutes} onChange={e => setManual(m => ({ ...m, minutes: e.target.value }))} />
                  </label>
                  <label className="tk-field">Why was it not timed?
                    <input className="input" value={manual.note} placeholder="e.g. called supplier for the part" onChange={e => setManual(m => ({ ...m, note: e.target.value }))} />
                  </label>
                </div>
                <div className="tk-manual-row">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                    onClick={() => timerAction(() => api.addTime(ticket.id, manual.minutes, manual.note), () => { setManual({ minutes: '', note: '' }); setManualOpen(false); })}>Add time</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setManualOpen(false)}>Cancel</button>
                </div>
              </div>
            ) : (
              <button type="button" className="tk-add" onClick={() => setManualOpen(true)}>+ Add time by hand (forgot the timer)</button>
            ))}

            <p className="tk-note">One timer per person: starting another ticket pauses this one as Interrupted. Waiting time is not counted as work. Time added by hand is allowed but flagged on the Time tab.</p>

            <div className="tk-comments">
              <CommentThread ticket={ticket} onUpdated={loadTicket} />
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
