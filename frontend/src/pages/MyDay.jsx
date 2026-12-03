import { useState, useEffect, useCallback } from 'react';
import { api } from '../api';
import { useAuth } from '../App';
import TicketModal from '../components/TicketModal';
import { fmtDur, dubaiTime, dubaiDate } from '../worktime';

// The agent's own view: what is running, what is open, today's checks.
export default function MyDay() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(() => {
    api.getMyDay().then(setData).catch(e => setError(e.message));
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load]);

  async function start(id) {
    setBusyId(id); setError('');
    try { await api.startTimer(id); load(); } catch (e) { setError(e.message); }
    finally { setBusyId(null); }
  }

  if (!data) return <div className="loading">{error || 'Loading...'}</div>;

  const checks = data.tickets.filter(t => t.checkId);
  const work = data.tickets.filter(t => !t.checkId);
  const running = data.tickets.find(t => t.timer.state === 'RUNNING' && t.timer.userId === user?.id);

  function row(t) {
    const st = t.timer.state;
    return (
      <div key={t.id} className={`md-row${t.overdue ? ' md-overdue' : ''}`} onClick={() => setOpenId(t.id)}>
        <div className="md-main">
          <div className="md-title"><span className="text-muted">#{t.id}</span> {t.title}</div>
          <div className="md-meta">
            <span className={`priority-badge priority-${t.priority.toLowerCase()}`}>{t.priority}</span>
            {t.dueDate && <span>{t.overdue ? 'Overdue, was due ' : 'Due '}{dubaiDate(t.dueDate)} {dubaiTime(t.dueDate)}</span>}
            {!t.assignedToId && <span className="md-open">Open to anyone</span>}
            {st === 'PAUSED' && <span className="md-paused">Paused: {t.timer.reason}</span>}
            {t.timer.workSec > 0 && <span>{fmtDur(t.timer.workSec)} worked</span>}
          </div>
        </div>
        <div className="md-act" onClick={e => e.stopPropagation()}>
          {st === 'RUNNING'
            ? <span className="tt-state tt-running">Working</span>
            : <button className="btn btn-primary btn-sm" disabled={busyId === t.id} onClick={() => start(t.id)}>{st === 'PAUSED' ? 'Resume' : 'Start'}</button>}
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>My day</h1>
        <span className="text-muted">{dubaiDate(data.date + 'T08:00:00Z')}</span>
      </div>

      <div className="dashboard-metrics">
        <div className="metric-card"><div className="cw-stat-label">Worked today</div><div className="cw-stat-value">{fmtDur(data.today.workSec)}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Waiting</div><div className="cw-stat-value">{fmtDur(data.today.waitSec)}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Closed today</div><div className="cw-stat-value">{data.today.closed}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Open tickets</div><div className="cw-stat-value">{work.length}</div></div>
      </div>

      {running && (
        <div className="md-now" onClick={() => setOpenId(running.id)}>
          <span className="tt-state tt-running">Now working</span>
          <strong>#{running.id} {running.title}</strong>
          <span className="text-muted">since {dubaiTime(running.timer.since)}</span>
        </div>
      )}

      {error && <p className="error-text">{error}</p>}

      <div className="section-label">Today's checks</div>
      {checks.length ? checks.map(row) : <p className="text-muted md-empty">No checks waiting.</p>}

      <div className="section-label">My tickets</div>
      {work.length ? work.map(row) : <p className="text-muted md-empty">Nothing open. Nice.</p>}

      {openId && <TicketModal ticketId={openId} onClose={() => setOpenId(null)} onUpdated={load} />}
    </div>
  );
}
