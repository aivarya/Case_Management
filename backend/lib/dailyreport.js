// Daily IT summary for the n8n morning email. Read-only: nothing here writes to the database.
// Figures follow the same rules as the screens they mirror:
//   PC Health  -> priorityOf/shortOf per check, minus exclusions (routes/pchealth.js)
//   Tickets    -> open = not DONE, overdue = dueDate before now
//   CW Compass -> idle from the last note, SLA from slaResolutionDue (frontend CompassPage enrich)
// "day" is a Dubai calendar date; the default is yesterday.
const { priorityOf, shortOf } = require('./pcchecks');
const { dubaiParts, dubaiInstant } = require('./worktime');

const DAY = 86400000;
const UNTOUCHED_DAYS = 3;
const STALE_DAYS = 14;
const PRIO_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };

const daysSince = (d, now) => (d ? Math.floor((now - new Date(d)) / DAY) : null);
const dateOnly = d => (d ? new Date(d).toISOString().slice(0, 10) : null);

// Same as CompassPage enrich(): the portal's updatedAt and breach flag are not reliable.
function enrichCompass(t, now) {
  const idle = daysSince(t.lastNoteAt || t.createdAt, now);
  const due = t.slaResolutionDue ? new Date(t.slaResolutionDue) : null;
  return {
    number: t.ticketNumber, title: t.title, priority: t.priority, requester: t.requester || 'Unknown',
    waitingOn: t.waitingOn, idle, stale: idle >= STALE_DAYS,
    slaOverdue: due && due < now ? daysSince(due, now) : 0,
    lastNoteBy: t.lastNoteBy || null,
  };
}
const byUrgencyThenSilence = (a, b) => (PRIO_RANK[a.priority] ?? 9) - (PRIO_RANK[b.priority] ?? 9) || b.idle - a.idle;

async function buildDailyReport(prisma, { withExclusions, isSilent }, opts = {}) {
  const now = opts.now || new Date();
  const today = dubaiParts(now).date;
  const day = opts.day || dubaiParts(new Date(now.getTime() - DAY)).date;
  const from = dubaiInstant(day, 0), to = new Date(from.getTime() + DAY);

  const [agents, pcs, open, created, logs, runningTimers, compassRaw, lastSync, checksToday] = await Promise.all([
    prisma.user.findMany({ where: { disabled: false, role: { in: ['ADMIN', 'AGENT'] } }, select: { id: true, name: true, role: true } }),
    prisma.pc.findMany({
      where: { active: true },
      include: {
        department: { select: { name: true } },
        reports: { orderBy: { receivedAt: 'desc' }, take: 1, select: { checks: true } },
        exclusions: true,
        tickets: { where: { OR: [{ status: { not: 'DONE' } }, { pcVerify: 'GAP' }] }, select: { id: true, status: true, pcVerify: true } },
      },
    }),
    prisma.ticket.findMany({
      where: { status: { not: 'DONE' } },
      select: {
        id: true, title: true, status: true, priority: true, channel: true, dueDate: true, updatedAt: true,
        assignedToId: true, checkId: true, checkDate: true, assignedTo: { select: { name: true } },
      },
    }),
    prisma.ticket.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { id: true, channel: true, createdBy: { select: { name: true } } },
    }),
    prisma.activityLog.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { ticketId: true, action: true, performedById: true, performedBy: { select: { name: true } } },
    }),
    prisma.timeEntry.findMany({
      where: { endedAt: null },
      select: { kind: true, startedAt: true, ticketId: true, user: { select: { name: true } } },
    }),
    prisma.compassTicket.findMany({ where: { open: true } }),
    prisma.compassSync.findFirst({ where: { ok: true }, orderBy: { startedAt: 'desc' }, select: { finishedAt: true, startedAt: true } }),
    prisma.ticket.count({ where: { checkId: { not: null }, checkDate: today, status: { not: 'DONE' } } }),
  ]);
  const blocked8d = await prisma.activityLog.count({
    where: { action: { startsWith: 'Close blocked' }, createdAt: { gte: new Date(to.getTime() - 8 * DAY), lt: to } },
  });

  // ------------------------------------------------------------ 1. PC Health
  const prioCount = { 1: 0, 2: 0, 3: 0, 4: 0 };
  const findings = new Map();
  const p1ByDept = new Map();
  const p1NoTicket = [], p12NoTicket = [];
  let gaps = 0;
  const silent = [];
  for (const pc of pcs) {
    if (isSilent(pc, now.getTime())) silent.push({ name: pc.name, since: dateOnly(pc.lastReportAt || pc.enrolledAt) });
    gaps += pc.tickets.filter(t => t.pcVerify === 'GAP').length;
    const live = withExclusions(pc.reports[0]?.checks, pc.exclusions).filter(c => c.status !== 'OK' && !c.excluded);
    if (!live.length) continue;
    const top = Math.min(...live.map(c => priorityOf(c)));
    prioCount[top] = (prioCount[top] || 0) + 1;
    if (top > 2) continue;
    for (const c of live.filter(c => priorityOf(c) <= 2)) {
      const k = shortOf(c);
      findings.set(k, (findings.get(k) || 0) + 1);
    }
    const hasOpen = pc.tickets.some(t => t.status !== 'DONE');
    if (!hasOpen) p12NoTicket.push(pc.name);
    if (top === 1) {
      const dept = pc.department?.name || 'No department';
      p1ByDept.set(dept, (p1ByDept.get(dept) || 0) + 1);
      if (!hasOpen) p1NoTicket.push(pc.name);
    }
  }
  silent.sort((a, b) => (a.since || '').localeCompare(b.since || ''));
  const pcHealth = {
    activePcs: pcs.length,
    priority: { p1: prioCount[1], p2: prioCount[2], p3: prioCount[3], p4: prioCount[4] },
    p1p2: prioCount[1] + prioCount[2],
    p1p2NoTicket: p12NoTicket.length,
    topFindings: [...findings].map(([finding, pcs]) => ({ finding, pcs })).sort((a, b) => b.pcs - a.pcs).slice(0, 8),
    p1ByDepartment: [...p1ByDept].map(([department, pcs]) => ({ department, pcs })).sort((a, b) => b.pcs - a.pcs),
    p1NoTicket: p1NoTicket.sort(),
    gaps,
    silent: silent.length,
    oldestSilent: silent[0] || null,
  };

  // ------------------------------------------------------------ 2. Tickets by agent
  // A close is logged as "Status changed from X to DONE" (ticket form) or "Finished" (timer).
  const isClose = a => a.action.startsWith('Status changed from') && a.action.endsWith('to DONE') || a.action === 'Finished';
  const closes = new Map(); // ticketId -> performer, so a ticket counts once
  for (const a of logs.filter(isClose)) closes.set(a.ticketId, a.performedById);
  const closedBy = id => [...closes.values()].filter(v => v === id).length;

  const rows = new Map();
  const row = (id, name) => rows.get(id) || rows.set(id, { agent: name, open: 0, overdue: 0, inReview: 0, untouched: 0, closedYesterday: 0 }).get(id);
  for (const t of open) {
    const r = t.assignedToId ? row(t.assignedToId, t.assignedTo.name) : row(0, 'Unassigned');
    r.open++;
    if (t.dueDate && t.dueDate < now) r.overdue++;
    if (t.status === 'IN_REVIEW') r.inReview++;
    if (now - t.updatedAt > UNTOUCHED_DAYS * DAY) r.untouched++;
  }
  for (const u of agents) { const n = closedBy(u.id); if (n) row(u.id, u.name).closedYesterday = n; }
  const byAgent = [...rows.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);
  const total = byAgent.reduce((s, r) => ({
    open: s.open + r.open, overdue: s.overdue + r.overdue, inReview: s.inReview + r.inReview,
    untouched: s.untouched + r.untouched, closedYesterday: s.closedYesterday + r.closedYesterday,
  }), { open: 0, overdue: 0, inReview: 0, untouched: 0, closedYesterday: 0 });
  const oldestOverdue = open.filter(t => t.dueDate && t.dueDate < now)
    .sort((a, b) => a.dueDate - b.dueDate || a.id - b.id).slice(0, 8)
    .map(t => ({ id: t.id, title: t.title, agent: t.assignedTo?.name || 'Unassigned', due: dateOnly(t.dueDate), priority: t.priority }));
  const createdBy = new Map();
  for (const t of created) createdBy.set(t.createdBy.name, (createdBy.get(t.createdBy.name) || 0) + 1);
  const tickets = {
    byAgent, total, oldestOverdue,
    createdYesterday: created.length,
    createdBy: [...createdBy].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n),
  };

  // ------------------------------------------------------------ 3. CW Compass
  const cw = compassRaw.map(t => enrichCompass(t, now));
  const waitingOnUs = cw.filter(t => t.waitingOn === 'OFC').sort((a, b) => b.idle - a.idle);
  const chase = cw.filter(t => t.waitingOn !== 'OFC' && (t.waitingOn === 'CW_NEVER_REPLIED' || t.slaOverdue > 0 || t.stale))
    .sort(byUrgencyThenSilence)
    .map(t => ({ ...t, why: [t.waitingOn === 'CW_NEVER_REPLIED' && 'CW never replied', t.stale && 'Silent', t.slaOverdue > 0 && 'past SLA'].filter(Boolean).join(', ') }));
  const compass = {
    lastSync: lastSync ? (lastSync.finishedAt || lastSync.startedAt) : null,
    counts: {
      outstanding: cw.length,
      urgent: cw.filter(t => t.priority === 'urgent').length,
      waitingOnUs: waitingOnUs.length,
      silent14: cw.filter(t => t.stale).length,
      pastSla: cw.filter(t => t.slaOverdue > 0).length,
      neverReplied: cw.filter(t => t.waitingOn === 'CW_NEVER_REPLIED').length,
    },
    waitingOnUs,
    chase: chase.slice(0, 5),
    chaseTotal: chase.length,
  };

  // ------------------------------------------------------------ 4. Running the department
  const timers = new Map();
  let oldestTimer = null;
  for (const e of runningTimers) {
    const k = e.user.name;
    timers.set(k, (timers.get(k) || 0) + 1);
    if (!oldestTimer || e.startedAt < oldestTimer) oldestTimer = e.startedAt;
  }
  const flagged = logs.filter(a => a.action.startsWith('Closed, but the PC still reports a problem'))
    .map(a => ({ id: a.ticketId, agent: a.performedBy.name }));
  const active = new Set(logs.map(a => a.performedById));
  const department = {
    runningTimers: runningTimers.length,
    timersByAgent: [...timers].map(([agent, n]) => ({ agent, n })).sort((a, b) => b.n - a.n),
    oldestTimer: dateOnly(oldestTimer),
    flaggedCloses: flagged,
    noActivity: agents.filter(u => u.role === 'AGENT' && !/^test/i.test(u.name) && !active.has(u.id)).map(u => u.name).sort(),
    closeBlocked8d: blocked8d,
    unassignedPortal: open.filter(t => t.channel === 'PORTAL' && !t.assignedToId).map(t => ({ id: t.id, title: t.title })),
    checksDueToday: checksToday,
  };

  // ------------------------------------------------------------ Top 5, fixed order of weight
  const big = byAgent.filter(r => r.agent !== 'Unassigned')[0];
  const urgentWait = waitingOnUs.filter(t => t.priority === 'urgent' || t.priority === 'high').sort((a, b) => b.idle - a.idle)[0];
  const top5 = [
    pcHealth.p1p2NoTicket && `${pcHealth.p1p2NoTicket} of the ${pcHealth.p1p2} P1/P2 PCs have no open ticket. Raise them from PC Health or decide to accept them.`,
    total.overdue && `${total.overdue} of ${total.open} open tickets are overdue.${big ? ` ${big.agent} holds ${big.overdue}.` : ''}`,
    urgentWait && `CW #${urgentWait.number} ${urgentWait.title} (${urgentWait.priority.toUpperCase()}) has waited on us for ${urgentWait.idle} days.`,
    department.runningTimers && `${department.runningTimers} timers left running since as far back as ${department.oldestTimer}; time figures are wrong until they are stopped.`,
    flagged.length && `${flagged.length} closed ticket${flagged.length > 1 ? 's were' : ' was'} flagged yesterday: the PC's next report still shows the problem.`,
    pcHealth.silent && `${pcHealth.silent} PCs have not reported for 3+ days.`,
    oldestOverdue[0] && `Oldest overdue: #${oldestOverdue[0].id} ${oldestOverdue[0].title} (${oldestOverdue[0].agent}, due ${oldestOverdue[0].due}).`,
  ].filter(Boolean).slice(0, 5);

  return { day, generatedAt: now.toISOString(), top5, pcHealth, tickets, compass, department };
}

module.exports = { buildDailyReport };
