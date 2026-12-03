import { useState, useEffect } from 'react';
import { api } from '../api';
import TicketModal from '../components/TicketModal';
import { DAYS, fmtDur, dubaiDate } from '../worktime';

function shift(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Admin: hands-on time per person for one Dubai week (Mon to Sun).
export default function TimeReport() {
  const [start, setStart] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);

  useEffect(() => {
    setData(null);
    api.getWeekReport(start).then(setData).catch(e => setError(e.message));
  }, [start]);

  if (!data) return <div className="loading">{error || 'Loading...'}</div>;

  const rows = data.rows.filter(r => r.workSec || r.waitSec || r.closed);
  const total = rows.reduce((a, r) => ({ work: a.work + r.workSec, wait: a.wait + r.waitSec, closed: a.closed + r.closed }), { work: 0, wait: 0, closed: 0 });
  const maxDay = Math.max(3600, ...rows.flatMap(r => r.byDay));

  return (
    <div className="page">
      <div className="page-header">
        <h1>Time</h1>
        <div className="week-nav">
          <button className="btn btn-ghost btn-sm" onClick={() => setStart(shift(data.start, -7))}>‹ Prev</button>
          <span>Week of {dubaiDate(data.start + 'T08:00:00Z')}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => setStart(shift(data.start, 7))}>Next ›</button>
          {start && <button className="btn btn-ghost btn-sm" onClick={() => setStart('')}>This week</button>}
        </div>
      </div>

      <div className="dashboard-metrics">
        <div className="metric-card"><div className="cw-stat-label">Hands-on time</div><div className="cw-stat-value">{fmtDur(total.work)}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Waiting on others</div><div className="cw-stat-value">{fmtDur(total.wait)}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Tickets closed</div><div className="cw-stat-value">{total.closed}</div></div>
        <div className="metric-card"><div className="cw-stat-label">Overdue now</div><div className={`cw-stat-value${data.overdue.length ? ' cw-bad' : ''}`}>{data.overdue.length}</div></div>
      </div>

      <div className="list-table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Person</th>
              {DAYS.map(d => <th key={d} className="num">{d}</th>)}
              <th className="num">Worked</th>
              <th className="num">Waiting</th>
              <th className="num">By hand</th>
              <th className="num">Closed</th>
              <th className="num">Checks</th>
              <th className="num">On time</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={14} className="text-muted">No time logged this week.</td></tr>}
            {rows.map(r => (
              <tr key={r.user.id}>
                <td>{r.user.name}</td>
                {r.byDay.map((s, i) => (
                  <td key={i} className="num">
                    <div className="day-bar" title={fmtDur(s)}><div style={{ height: `${Math.round((s / maxDay) * 100)}%` }} /></div>
                    <span className="day-num">{s ? fmtDur(s) : ''}</span>
                  </td>
                ))}
                <td className="num"><strong>{fmtDur(r.workSec)}</strong></td>
                <td className="num">{fmtDur(r.waitSec)}</td>
                <td className={`num${r.workSec && r.manualSec / r.workSec > 0.3 ? ' cw-bad' : ''}`} title="Time added by hand, not timed">{fmtDur(r.manualSec)}</td>
                <td className="num">{r.closed}</td>
                <td className="num">{r.checksDone}</td>
                <td className="num">{r.onTimePct == null ? '' : `${r.onTimePct}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="invoice-split" style={{ marginTop: '1.5rem' }}>
        <div>
          <div className="section-label">Most time this week</div>
          {data.topTickets.length === 0 && <p className="text-muted">None.</p>}
          {data.topTickets.map(t => (
            <div key={t.ticket.id} className="md-row" onClick={() => setOpenId(t.ticket.id)}>
              <div className="md-main"><div className="md-title"><span className="text-muted">#{t.ticket.id}</span> {t.ticket.title}</div></div>
              <div className="md-act"><strong>{fmtDur(t.workSec)}</strong>{t.waitSec ? <span className="text-muted"> · waited {fmtDur(t.waitSec)}</span> : null}</div>
            </div>
          ))}
        </div>
        <div>
          <div className="section-label">Overdue now</div>
          {data.overdue.length === 0 && <p className="text-muted">Nothing overdue.</p>}
          {data.overdue.map(t => (
            <div key={t.id} className="md-row md-overdue" onClick={() => setOpenId(t.id)}>
              <div className="md-main">
                <div className="md-title"><span className="text-muted">#{t.id}</span> {t.title}</div>
                <div className="md-meta"><span>Due {dubaiDate(t.dueDate)}</span><span>{t.assignedTo?.name || 'Unassigned'}</span></div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {openId && <TicketModal ticketId={openId} onClose={() => setOpenId(null)} onUpdated={() => setStart(s => s)} />}
    </div>
  );
}
