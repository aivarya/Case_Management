// Time report (admin) and My day (every user). Mounted at /api/reports.
const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const crypto = require('crypto');
const { dubaiParts, dubaiInstant, sumEntries, timerState } = require('../lib/worktime');
const { buildDailyReport } = require('../lib/dailyreport');
const { withExclusions, isSilent } = require('./pchealth');
const router = express.Router();

// GET /api/reports/daily?day=YYYY-MM-DD  (default: yesterday, Dubai)
// For the n8n morning email. No session: header X-Report-Token must match REPORT_TOKEN.
// Read-only. Off when REPORT_TOKEN is not set.
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
router.get('/daily', async (req, res) => {
  const token = process.env.REPORT_TOKEN;
  if (!token) return res.status(503).json({ error: 'Daily report is switched off on the server' });
  if (!crypto.timingSafeEqual(sha(req.get('X-Report-Token') || ''), sha(token))) return res.status(401).json({ error: 'Wrong token' });
  const day = req.query.day;
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ error: 'day must be YYYY-MM-DD' });
  try {
    res.json(await buildDailyReport(req.prisma, { withExclusions, isSilent }, { day }));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// Monday of the Dubai week that holds `dateStr` (or today).
function weekStart(dateStr) {
  const p = dubaiParts(dateStr ? dubaiInstant(dateStr, 720) : new Date());
  const d = new Date(Date.parse(p.date + 'T00:00:00Z') - p.weekday * 86400000);
  return d.toISOString().slice(0, 10);
}

// GET /api/reports/week?start=YYYY-MM-DD
router.get('/week', requireAdmin, async (req, res) => {
  const prisma = req.prisma;
  try {
    const start = weekStart(req.query.start);
    const from = dubaiInstant(start, 0);
    const to = new Date(from.getTime() + 7 * 86400000);
    const now = new Date();

    const [users, entries, closed] = await Promise.all([
      prisma.user.findMany({ where: { disabled: false, role: { not: 'PORTAL' } }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' } }),
      prisma.timeEntry.findMany({
        where: { startedAt: { lt: to }, OR: [{ endedAt: null }, { endedAt: { gt: from } }] },
        include: { ticket: { select: { id: true, title: true, status: true } } },
      }),
      prisma.ticket.findMany({
        where: { status: 'DONE', updatedAt: { gte: from, lt: to } },
        select: { id: true, assignedToId: true, dueDate: true, updatedAt: true, checkId: true },
      }),
    ]);

    const rows = users.map(u => {
      const mine = entries.filter(e => e.userId === u.id);
      const sums = sumEntries(mine, from, to, now);
      const done = closed.filter(t => t.assignedToId === u.id);
      const withDue = done.filter(t => t.dueDate);
      // A due date saved without a time (midnight UTC) means "by the end of that day", Dubai time.
      const dueBy = d => (d.getUTCHours() || d.getUTCMinutes()) ? d : new Date(d.getTime() + 20 * 3600000);
      const onTime = withDue.filter(t => t.updatedAt <= dueBy(t.dueDate)).length;
      const byDay = Array.from({ length: 7 }, (_, i) => {
        const a = new Date(from.getTime() + i * 86400000);
        return sumEntries(mine.filter(e => e.kind === 'WORK'), a, new Date(a.getTime() + 86400000), now).workSec;
      });
      return {
        user: u, ...sums, byDay,
        closed: done.length,
        checksDone: done.filter(t => t.checkId).length,
        onTimePct: withDue.length ? Math.round((onTime / withDue.length) * 100) : null,
      };
    });

    // Tickets with the most time this week.
    const perTicket = new Map();
    for (const e of entries) {
      const s = sumEntries([e], from, to, now);
      const cur = perTicket.get(e.ticketId) || { ticket: e.ticket, workSec: 0, waitSec: 0 };
      cur.workSec += s.workSec; cur.waitSec += s.waitSec;
      perTicket.set(e.ticketId, cur);
    }
    const topTickets = [...perTicket.values()].sort((a, b) => b.workSec - a.workSec).slice(0, 10);

    const overdue = await prisma.ticket.findMany({
      where: { status: { not: 'DONE' }, dueDate: { lt: now } },
      select: { id: true, title: true, dueDate: true, assignedTo: { select: { name: true } } },
      orderBy: { dueDate: 'asc' }, take: 20,
    });

    res.json({ start, rows, topTickets, overdue });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// GET /api/reports/myday : my open tickets with timer state, and today's open checks.
router.get('/myday', requireAuth, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, now = new Date();
  try {
    const today = dubaiParts(now);
    const dayFrom = dubaiInstant(today.date, 0);

    const tickets = await prisma.ticket.findMany({
      where: {
        status: { not: 'DONE' },
        OR: [{ assignedToId: me }, { checkId: { not: null }, assignedToId: null }],
      },
      include: { timeEntries: true, check: { select: { id: true, kind: true, name: true } } },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    });

    const myEntriesToday = await prisma.timeEntry.findMany({
      where: { userId: me, OR: [{ endedAt: null }, { endedAt: { gt: dayFrom } }] },
    });
    const todaySums = sumEntries(myEntriesToday, dayFrom, null, now);
    const closedToday = await prisma.ticket.count({ where: { assignedToId: me, status: 'DONE', updatedAt: { gte: dayFrom } } });

    res.json({
      date: today.date,
      today: { ...todaySums, closed: closedToday },
      tickets: tickets.map(({ timeEntries, ...t }) => ({
        ...t,
        timer: timerState(timeEntries),
        overdue: !!(t.dueDate && t.dueDate < now),
      })),
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
