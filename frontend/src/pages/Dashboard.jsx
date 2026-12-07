import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Chart } from 'chart.js/auto';
import { api } from '../api';
import { useAuth } from '../App';
import TicketModal from '../components/TicketModal';
import CreateTicketForm from './CreateTicketForm';

// ─── Constants ───────────────────────────────────────────────────────────────

const STATUS_LABELS = { TODO: 'To Do', IN_PROGRESS: 'In Progress', IN_REVIEW: 'In Review', DONE: 'Done' };

const PRIORITY_COLORS = {
  CRITICAL: '#E24B4A',
  HIGH:     '#EF9F27',
  MEDIUM:   '#378ADD',
  LOW:      '#639922',
};
const PRIORITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

const TICK   = { color: '#636c66', font: { size: 10 } };
const GRID   = 'rgba(20,26,22,0.08)';
const COMMON = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } };

// ─── Invoice helpers (shared with InvoicePage) ────────────────────────────────
const USD_TO_AED = 3.6725;
function toAED(amount, currency) { return currency === 'USD' ? amount * USD_TO_AED : amount; }
function fmtAED(amount) { return 'AED ' + amount.toLocaleString('en-AE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function parseTermsDays(pt) {
  if (!pt) return null;
  const lower = pt.toLowerCase().trim();
  if (lower === 'immediate' || lower === 'cod') return 0;
  const m = lower.match(/\d+/);
  return m ? parseInt(m[0]) : null;
}

const CARD_STYLE = {
  background: 'var(--bg-card)',
  border: '1px solid var(--border)',
  borderRadius: '8px',
  padding: '12px 14px',
};

const SECTION_LABEL = {
  fontSize: '11px',
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  marginBottom: '8px',
  fontWeight: 600,
};

// ─── Shared components ────────────────────────────────────────────────────────

function ChartLegend({ items }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '8px' }}>
      {items.map(item => (
        <span key={item.label} style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <span style={{ width: '9px', height: '9px', borderRadius: '2px', background: item.color, display: 'inline-block', flexShrink: 0 }} />
          {item.label}
        </span>
      ))}
    </div>
  );
}

// ─── Overview (top of the dashboard) ─────────────────────────────────────────

const PERIODS = [
  { days: 7,  label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
];

const ICONS = {
  ticket: <path d="M3 8a2 2 0 0 0 0 4v3a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3a2 2 0 0 1 0-4V5a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v3z" />,
  alert:  <><path d="M10 3 2 17h16L10 3z" /><path d="M10 9v3.5M10 14.6v.1" /></>,
  check:  <><circle cx="10" cy="10" r="7.5" /><path d="m6.8 10.2 2.2 2.2 4.2-4.6" /></>,
  bars:   <path d="M5 16V11M10 16V5M15 16V8M3 16.5h14" />,
  cal:    <><rect x="3" y="4.5" width="14" height="12" rx="1.5" /><path d="M3 8.5h14M7 3v3M13 3v3" /></>,
};

function Icon({ name, size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function KpiCard({ icon, label, value, sub, tone, onClick }) {
  return (
    <button type="button" className={`dx-kpi${tone ? ` dx-kpi-${tone}` : ''}`} onClick={onClick}>
      <span className="dx-kpi-icon"><Icon name={icon} /></span>
      <span className="dx-kpi-body">
        <span className="dx-kpi-label">{label}</span>
        <span className="dx-kpi-value">{value}</span>
        {sub && <span className="dx-kpi-sub">{sub}</span>}
      </span>
    </button>
  );
}

function initialsOf(name) {
  return name ? name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : '';
}

function fmtDay(d) {
  return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function RecentTickets({ tickets, onOpen }) {
  const recent = [...tickets].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 7);
  const todayStr = new Date().toDateString();
  const updatedToday = tickets.filter(t => new Date(t.updatedAt).toDateString() === todayStr).length;

  return (
    <section className="dx-card">
      <h2 className="dx-title">Recent tickets</h2>
      <p className="dx-sub">{updatedToday === 1 ? '1 ticket updated today' : `${updatedToday} tickets updated today`}</p>
      {recent.length === 0 ? (
        <p className="dx-empty">No tickets yet.</p>
      ) : (
        <table className="dx-table">
          <thead>
            <tr><th>Ticket</th><th>Priority</th><th>Status</th><th>Assignee</th><th>Updated</th></tr>
          </thead>
          <tbody>
            {recent.map(t => (
              <tr key={t.id} onClick={() => onOpen(t.id)}>
                <td>
                  <div className="dx-tk-title">{t.title}</div>
                  <div className="dx-tk-id">#{t.id}</div>
                </td>
                <td>
                  <span className="dx-prio">
                    <span className="dx-dot" style={{ background: PRIORITY_COLORS[t.priority] }} />
                    {t.priority.charAt(0) + t.priority.slice(1).toLowerCase()}
                  </span>
                </td>
                <td>
                  <span className={`status-badge status-${t.status.toLowerCase()}`}>{STATUS_LABELS[t.status] || t.status}</span>
                </td>
                <td>
                  {t.assignedTo?.name
                    ? <span className="dx-avatar" title={t.assignedTo.name}>{initialsOf(t.assignedTo.name)}</span>
                    : <span className="dx-muted">Unassigned</span>}
                </td>
                <td className="dx-muted-cell">{fmtDay(t.updatedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function PriorityBars({ tickets }) {
  const counts = PRIORITIES.map(p => tickets.filter(t => t.priority === p).length);
  const max = Math.max(1, ...counts);
  return (
    <section className="dx-card">
      <h2 className="dx-title">Tickets by priority</h2>
      <p className="dx-sub">All {tickets.length} tickets · includes resolved</p>
      <div className="dx-bars">
        {PRIORITIES.map((p, i) => (
          <div key={p} className="dx-bar-row">
            <span className="dx-bar-label">
              <span className="dx-dot" style={{ background: counts[i] ? PRIORITY_COLORS[p] : '#a8aca9' }} />
              {p.charAt(0) + p.slice(1).toLowerCase()}
            </span>
            <span className="dx-bar-track">
              <span className="dx-bar-fill" style={{ width: `${(counts[i] / max) * 100}%`, background: PRIORITY_COLORS[p] }} />
            </span>
            <span className="dx-bar-count">{counts[i]}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

// Open tickets per department, split into within due date and overdue.
function DepartmentBars({ tickets, today }) {
  const rows = {};
  tickets.filter(t => t.status !== 'DONE').forEach(t => {
    const name = t.department?.name || 'No department';
    if (!rows[name]) rows[name] = { name, ok: 0, overdue: 0 };
    if (t.dueDate && new Date(t.dueDate) < today) rows[name].overdue++;
    else rows[name].ok++;
  });
  const all = Object.values(rows).sort((a, b) => {
    if (a.name === 'No department') return 1;
    if (b.name === 'No department') return -1;
    return (b.ok + b.overdue) - (a.ok + a.overdue) || a.name.localeCompare(b.name);
  });
  const MAX_ROWS = 6;
  let list = all;
  if (all.length > MAX_ROWS) {
    const named = all.filter(r => r.name !== 'No department');
    const none = all.find(r => r.name === 'No department');
    const keep = named.slice(0, none ? MAX_ROWS - 2 : MAX_ROWS - 1);
    const rest = named.slice(keep.length).reduce((acc, r) => ({ ...acc, ok: acc.ok + r.ok, overdue: acc.overdue + r.overdue }), { name: 'Other departments', ok: 0, overdue: 0 });
    list = [...keep, rest, ...(none ? [none] : [])];
  }
  const max = Math.max(1, ...list.map(r => r.ok + r.overdue));

  return (
    <section className="dx-card">
      <h2 className="dx-title">Open tickets by department</h2>
      <p className="dx-sub">Current backlog · overdue highlighted</p>
      {list.length === 0 ? (
        <p className="dx-empty">No open tickets.</p>
      ) : (
        <>
          <div className="dx-bars dx-dept-bars">
            {list.map(r => {
              const total = r.ok + r.overdue;
              return (
                <div key={r.name} className="dx-bar-row dx-dept-row" title={`${r.name}: ${r.ok} within due date, ${r.overdue} overdue`}>
                  <span className={`dx-bar-label dx-dept-label${r.name === 'No department' ? ' dx-muted' : ''}`}>{r.name}</span>
                  <span className="dx-dept-track">
                    <span className="dx-dept-stack" style={{ width: `${(total / max) * 100}%` }}>
                      {r.ok > 0 && <span className="dx-dept-ok" style={{ flex: r.ok }} />}
                      {r.overdue > 0 && <span className="dx-dept-late" style={{ flex: r.overdue }} />}
                    </span>
                  </span>
                  <span className="dx-bar-count">{total}</span>
                </div>
              );
            })}
          </div>
          <div className="dx-dept-legend">
            <span><span className="dx-swatch dx-dept-ok" />Within due date</span>
            <span><span className="dx-swatch dx-dept-late" />Overdue</span>
          </div>
        </>
      )}
    </section>
  );
}

// Buckets for the activity chart: one per day up to 30 days, one per week beyond that.
function activityBuckets(days) {
  const end = new Date(); end.setHours(0, 0, 0, 0);
  const step = days > 30 ? 7 : 1;
  const buckets = [];
  for (let offset = days - 1; offset >= 0; offset -= step) {
    const start = new Date(end); start.setDate(end.getDate() - offset);
    const stop = new Date(start); stop.setDate(start.getDate() + step);
    buckets.push({ start, stop, label: fmtDay(start) });
  }
  return buckets;
}

function TicketActivity({ tickets, period }) {
  const canvasRef = useRef(null);
  const buckets = activityBuckets(period.days);
  const inBucket = (d, b) => { const x = new Date(d); return x >= b.start && x < b.stop; };
  const opened = buckets.map(b => tickets.filter(t => inBucket(t.createdAt, b)).length);
  const resolved = buckets.map(b => tickets.filter(t => t.status === 'DONE' && inBucket(t.updatedAt, b)).length);
  const totalOpened = opened.reduce((a, b) => a + b, 0);
  const totalResolved = resolved.reduce((a, b) => a + b, 0);

  useEffect(() => {
    if (!canvasRef.current) return;
    const chart = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: buckets.map(b => b.label),
        datasets: [
          { label: 'Opened',   data: opened,   backgroundColor: '#2f7ad9', borderRadius: 3, barPercentage: 0.8, categoryPercentage: 0.6 },
          { label: 'Resolved', data: resolved, backgroundColor: '#2e9a47', borderRadius: 3, barPercentage: 0.8, categoryPercentage: 0.6 },
        ],
      },
      options: {
        ...COMMON,
        scales: {
          x: { ticks: { ...TICK, font: { size: 11 }, maxRotation: 0, autoSkip: true }, grid: { color: GRID } },
          y: { min: 0, ticks: { ...TICK, font: { size: 11 }, stepSize: 1, precision: 0 }, grid: { color: GRID } },
        },
      },
    });
    return () => chart.destroy();
  }, [tickets, period.days]);

  return (
    <section className="dx-card">
      <div className="dx-card-head">
        <div>
          <h2 className="dx-title">Ticket activity</h2>
          <p className="dx-sub">Opened vs. resolved · {period.label.toLowerCase()}</p>
        </div>
        <div className="dx-legend">
          <span><span className="dx-swatch" style={{ background: '#2f7ad9' }} />{totalOpened} opened</span>
          <span><span className="dx-swatch" style={{ background: '#2e9a47' }} />{totalResolved} resolved</span>
        </div>
      </div>
      <div className="dx-chart"><canvas ref={canvasRef} /></div>
    </section>
  );
}

function HealthBanner({ overdue, critical, onOpen }) {
  if (overdue === 0 && critical === 0) {
    return (
      <div className="dx-banner dx-banner-ok">
        <span className="dx-banner-icon"><Icon name="check" size={20} /></span>
        No overdue or critical open tickets
      </div>
    );
  }
  const parts = [];
  if (overdue) parts.push(`${overdue} overdue`);
  if (critical) parts.push(`${critical} critical open`);
  return (
    <button type="button" className="dx-banner dx-banner-warn" onClick={() => onOpen(overdue ? 'overdue' : 'critical')}>
      <span className="dx-banner-icon"><Icon name="alert" size={20} /></span>
      {parts.join(' and ')} {overdue + critical === 1 ? 'ticket needs' : 'tickets need'} attention
    </button>
  );
}

function AgentPerformance({ tickets }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const agentMap = {};
    tickets.forEach(t => {
      if (t.assignedTo) {
        const { id, name } = t.assignedTo;
        if (!agentMap[id]) agentMap[id] = { name, assigned: 0, resolved: 0 };
        agentMap[id].assigned++;
        if (t.status === 'DONE') agentMap[id].resolved++;
      }
    });
    const agents        = Object.values(agentMap);
    const agentNames    = agents.length ? agents.map(a => a.name)     : ['No agents'];
    const assignedData  = agents.length ? agents.map(a => a.assigned) : [0];
    const resolvedData  = agents.length ? agents.map(a => a.resolved) : [0];

    const chart = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: agentNames,
        datasets: [
          { label: 'Assigned', data: assignedData, backgroundColor: 'rgba(0,194,255,0.85)',  barPercentage: 0.6, categoryPercentage: 0.7, borderRadius: 3 },
          { label: 'Resolved', data: resolvedData, backgroundColor: 'rgba(176,68,255,0.85)', barPercentage: 0.6, categoryPercentage: 0.7, borderRadius: 3 },
        ],
      },
      options: {
        ...COMMON,
        scales: {
          x: { ticks: { ...TICK, autoSkip: false, maxRotation: 30 }, grid: { display: false } },
          y: { min: 0, ticks: { ...TICK, stepSize: 1 }, grid: { color: GRID } },
        },
      },
    });
    return () => chart.destroy();
  }, [tickets]);

  return (
    <div style={CARD_STYLE}>
      <p style={SECTION_LABEL}>Agent Performance · Assigned vs Resolved</p>
      <ChartLegend items={[{ label: 'Assigned', color: 'rgba(0,194,255,0.85)' }, { label: 'Resolved', color: 'rgba(176,68,255,0.85)' }]} />
      <div style={{ position: 'relative', height: '180px' }}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}

function WeeklyTrend({ tickets }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const now = new Date();
    const weeks = Array.from({ length: 4 }, (_, i) => {
      const end = new Date(now); end.setDate(now.getDate() - i * 7);
      const start = new Date(end); start.setDate(end.getDate() - 6);
      return { start, end, label: `Wk ${4 - i}` };
    }).reverse();

    const opened   = weeks.map(w => tickets.filter(t => { const d = new Date(t.createdAt); return d >= w.start && d <= w.end; }).length);
    const resolved = weeks.map(w => tickets.filter(t => { const d = new Date(t.updatedAt); return t.status === 'DONE' && d >= w.start && d <= w.end; }).length);

    const chart = new Chart(canvasRef.current, {
      type: 'line',
      data: {
        labels: weeks.map(w => w.label),
        datasets: [
          { label: 'Opened',   data: opened,   borderColor: '#378ADD', backgroundColor: 'rgba(55,138,221,0.1)',  fill: true, tension: 0.4, pointRadius: 4, borderWidth: 2 },
          { label: 'Resolved', data: resolved, borderColor: '#1D9E75', backgroundColor: 'rgba(29,158,117,0.1)', fill: true, tension: 0.4, pointRadius: 4, borderWidth: 2 },
        ],
      },
      options: {
        ...COMMON,
        scales: {
          x: { ticks: TICK, grid: { color: GRID } },
          y: { min: 0, ticks: { ...TICK, stepSize: 1 }, grid: { color: GRID } },
        },
      },
    });
    return () => chart.destroy();
  }, [tickets]);

  return (
    <div style={CARD_STYLE}>
      <p style={SECTION_LABEL}>Weekly Trend · Last 4 Weeks</p>
      <ChartLegend items={[{ label: 'Opened', color: '#378ADD' }, { label: 'Resolved', color: '#1D9E75' }]} />
      <div style={{ position: 'relative', height: '180px' }}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}

function MonthlyTrend({ tickets }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      return { year: d.getFullYear(), month: d.getMonth(), label: d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) };
    });

    const opened   = months.map(m => tickets.filter(t => { const d = new Date(t.createdAt); return d.getFullYear() === m.year && d.getMonth() === m.month; }).length);
    const resolved = months.map(m => tickets.filter(t => { const d = new Date(t.updatedAt); return t.status === 'DONE' && d.getFullYear() === m.year && d.getMonth() === m.month; }).length);

    const chart = new Chart(canvasRef.current, {
      type: 'bar',
      data: {
        labels: months.map(m => m.label),
        datasets: [
          { label: 'Opened',   data: opened,   backgroundColor: 'rgba(55,138,221,0.85)',  barPercentage: 0.6, categoryPercentage: 0.7, borderRadius: 3 },
          { label: 'Resolved', data: resolved, backgroundColor: 'rgba(29,158,117,0.85)', barPercentage: 0.6, categoryPercentage: 0.7, borderRadius: 3 },
        ],
      },
      options: {
        ...COMMON,
        scales: {
          x: { ticks: TICK, grid: { display: false } },
          y: { min: 0, ticks: { ...TICK, stepSize: 1 }, grid: { color: GRID } },
        },
      },
    });
    return () => chart.destroy();
  }, [tickets]);

  return (
    <div style={CARD_STYLE}>
      <p style={SECTION_LABEL}>Monthly Trend · Last 6 Months</p>
      <ChartLegend items={[{ label: 'Opened', color: 'rgba(55,138,221,0.85)' }, { label: 'Resolved', color: 'rgba(29,158,117,0.85)' }]} />
      <div style={{ position: 'relative', height: '180px' }}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}

// ─── Supplier Invoice Summary (admin only) ───────────────────────────────────

function SupplierInvoiceSummary({ invoices, suppliers, onNavigate }) {
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const rowMap = {};
  suppliers.forEach(s => {
    rowMap[s.id] = { supplier: s, outstanding: 0, totalAED: 0, overdueAED: 0 };
  });

  invoices.forEach(inv => {
    if (inv.status === 'PAID' || inv.status === 'REJECTED') return;
    const row = rowMap[inv.supplierId];
    if (!row) return;
    const amtAED = toAED(inv.amount, inv.currency);
    row.outstanding++;
    row.totalAED += amtAED;
    const termsDays = parseTermsDays(row.supplier.paymentTerms);
    if (termsDays !== null) {
      const due = new Date(inv.invoiceDate);
      due.setDate(due.getDate() + termsDays);
      due.setHours(0, 0, 0, 0);
      if (today > due) row.overdueAED += amtAED;
    }
  });

  const rows = Object.values(rowMap)
    .filter(r => r.outstanding > 0)
    .sort((a, b) => b.totalAED - a.totalAED);

  if (rows.length === 0) return null;

  const totalInv    = rows.reduce((s, r) => s + r.outstanding, 0);
  const grandTotal  = rows.reduce((s, r) => s + r.totalAED, 0);
  const grandOverdue = rows.reduce((s, r) => s + r.overdueAED, 0);

  return (
    <div style={{ ...CARD_STYLE, marginTop: '10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
        <p style={{ ...SECTION_LABEL, marginBottom: 0 }}>Supplier Invoice Summary</p>
        <button className="btn btn-ghost btn-sm" onClick={onNavigate} style={{ fontSize: '11px' }}>View All →</button>
      </div>
      <div className="list-table-wrapper">
        <table className="list-table" style={{ fontSize: '12px' }}>
          <thead>
            <tr>
              <th>Supplier</th>
              <th>Payment Terms</th>
              <th style={{ textAlign: 'right' }}>Outstanding Inv.</th>
              <th style={{ textAlign: 'right' }}>Total Due (AED)</th>
              <th style={{ textAlign: 'right' }}>Overdue (AED)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row.supplier.id}>
                <td style={{ fontWeight: 500 }}>{row.supplier.name}</td>
                <td><span className="inv-terms-badge">{row.supplier.paymentTerms}</span></td>
                <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{row.outstanding}</td>
                <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: 'var(--primary)' }}>{fmtAED(row.totalAED)}</td>
                <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                  {row.overdueAED > 0
                    ? <span style={{ color: '#ef4444', fontWeight: 600 }}>{fmtAED(row.overdueAED)}</span>
                    : <span style={{ color: 'var(--text-muted)' }}>-</span>
                  }
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: '1px solid var(--border)' }}>
              <td colSpan={2} style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: '11px', paddingTop: '8px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total</td>
              <td style={{ textAlign: 'right', fontWeight: 700, paddingTop: '8px' }}>{totalInv}</td>
              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--primary)', paddingTop: '8px' }}>{fmtAED(grandTotal)}</td>
              <td style={{ textAlign: 'right', fontWeight: 700, color: grandOverdue > 0 ? '#b42318' : 'var(--text-muted)', paddingTop: '8px' }}>
                {grandOverdue > 0 ? fmtAED(grandOverdue) : '-'}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {grandOverdue > 0 && (
        <p style={{ fontSize: '11px', color: '#ef4444', marginTop: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span>⚠</span>
          <span>{fmtAED(grandOverdue)} requires immediate settlement</span>
        </p>
      )}
    </div>
  );
}

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tickets, setTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [invoices, setInvoices] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [periodDays, setPeriodDays] = useState(7);
  const [rotation, setRotation] = useState(null);

  useEffect(() => { loadTickets(); }, []);
  useEffect(() => { api.getRotation().then(setRotation).catch(() => {}); }, []);

  useEffect(() => {
    if (user?.role !== 'ADMIN') return;
    Promise.all([api.getInvoices(), api.getSuppliers()])
      .then(([invs, sups]) => { setInvoices(invs); setSuppliers(sups); })
      .catch(() => {});
  }, [user]);

  async function loadTickets() {
    try {
      const data = await api.getTickets();
      setTickets(data);
    } finally {
      setLoading(false);
    }
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const isAdmin  = user?.role === 'ADMIN';
  const period   = PERIODS.find(p => p.days === periodDays) || PERIODS[0];
  const since    = new Date(today); since.setDate(today.getDate() - (period.days - 1));

  const openCount     = tickets.filter(t => t.status !== 'DONE').length;
  const overdueCount  = tickets.filter(t => t.dueDate && new Date(t.dueDate) < today && t.status !== 'DONE').length;
  const criticalCount = tickets.filter(t => t.priority === 'CRITICAL' && t.status !== 'DONE').length;
  const resolvedInPeriod = tickets.filter(t => t.status === 'DONE' && new Date(t.updatedAt) >= since).length;
  const openedInPeriod   = tickets.filter(t => new Date(t.createdAt) >= since);
  const openedDone       = openedInPeriod.filter(t => t.status === 'DONE').length;
  const rate = openedInPeriod.length ? Math.round((openedDone / openedInPeriod.length) * 100) : null;

  if (loading) return <div className="loading">Loading...</div>;

  const toList = filter => navigate(`/list?filter=${filter}`);
  const todayLabel = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="page dx-page">

      <div className="dx-header">
        <div>
          <h1 className="dx-h1">Dashboard</h1>
          <p className="dx-tagline">Your service desk at a glance</p>
        </div>
        <div className="dx-actions">
          <span className="dx-chip"><Icon name="cal" size={18} />{todayLabel}</span>
          <select className="dx-select" value={periodDays} onChange={e => setPeriodDays(Number(e.target.value))} aria-label="Period">
            {PERIODS.map(p => <option key={p.days} value={p.days}>{p.label}</option>)}
          </select>
          <button className="btn btn-primary dx-new" onClick={() => setShowCreate(true)}>+ New ticket</button>
        </div>
      </div>

      {rotation && rotation.mine.length > 0 && (
        <p className="dx-tagline" style={{ margin: '0 0 1rem' }}>
          <strong>Your departments</strong> (Plan {rotation.activePlan}
          {rotation.nextSwitch && !rotation.skipNext
            ? `, until ${new Date(new Date(rotation.nextSwitch).getTime() - 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' })}`
            : ''}): {rotation.mine.join(', ')}
        </p>
      )}

      <div className="dx-kpis">
        <KpiCard icon="ticket" label="Open tickets" value={openCount} onClick={() => toList('open')} />
        <KpiCard icon="alert" label="Overdue tickets" value={overdueCount}
          sub={overdueCount ? 'Past their due date' : 'All on track'} tone={overdueCount ? 'bad' : null}
          onClick={() => toList('overdue')} />
        <KpiCard icon="check" label={period.days === 7 ? 'Resolved this week' : `Resolved, ${period.label.toLowerCase()}`}
          value={resolvedInPeriod} onClick={() => toList('resolved')} />
        <KpiCard icon="bars" label="Resolution rate" value={rate === null ? '-' : `${rate}%`}
          sub={openedInPeriod.length ? `${openedDone} of ${openedInPeriod.length} tickets` : 'No tickets opened'}
          onClick={() => toList('resolved')} />
      </div>

      <div className="dx-row">
        <RecentTickets tickets={tickets} onOpen={setSelectedTicketId} />
        <div className="dx-side">
          <PriorityBars tickets={tickets} />
          <DepartmentBars tickets={tickets} today={today} />
        </div>
      </div>

      <TicketActivity tickets={tickets} period={period} />

      <HealthBanner overdue={overdueCount} critical={criticalCount} onOpen={toList} />

      {/* Admin only: the existing deeper charts and invoices */}
      {/* Row 4 · Admin only: 3 charts */}
      {isAdmin && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px', marginTop: '10px' }}>
          <AgentPerformance tickets={tickets} />
          <WeeklyTrend tickets={tickets} />
          <MonthlyTrend tickets={tickets} />
        </div>
      )}

      {/* Row 5 · Admin only: Supplier Invoice Summary */}
      {isAdmin && (
        <SupplierInvoiceSummary
          invoices={invoices}
          suppliers={suppliers}
          onNavigate={() => navigate('/invoices')}
        />
      )}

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
