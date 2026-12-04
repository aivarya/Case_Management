// Recurring checks: every minute, raise today's ticket for each active check whose
// time has come. The unique (checkId, checkDate) index makes this safe to run twice.
const { dubaiParts, dubaiInstant, hm } = require('./worktime');
const { resolveSection } = require('./sections');

function isDueToday(check, today) {
  if (check.freq === 'MONTHLY') return today.monthDay === check.monthDay;
  return (check.days || []).includes(today.weekday);
}

function describe(check) {
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const d = [...(check.days || [])].sort();
  let when;
  if (check.freq === 'MONTHLY') when = `Monthly on day ${check.monthDay}`;
  else if (d.length === 7) when = 'Every day';
  else if (d.join() === '0,1,2,3,4') when = 'Mon to Fri';
  else when = d.map(x => DAYS[x]).join(', ') || 'No days picked';
  return `${when} at ${hm(check.timeMin)}, due ${hm(check.timeMin + check.slaMin)}`;
}

async function raiseDueChecks(prisma, now = new Date()) {
  const today = dubaiParts(now);
  const checks = await prisma.recurringCheck.findMany({ where: { active: true } });
  if (!checks.length) return 0;

  const admin = await prisma.user.findFirst({ where: { role: 'ADMIN', disabled: false }, orderBy: { id: 'asc' } });
  if (!admin) return 0;

  let created = 0;
  for (const c of checks) {
    if (!isDueToday(c, today) || today.minute < c.timeMin) continue;
    const runAt = dubaiInstant(today.date, c.timeMin);
    // A check added after today's slot starts tomorrow, not straight away.
    if (c.createdAt > runAt) continue;

    const exists = await prisma.ticket.findFirst({ where: { checkId: c.id, checkDate: today.date }, select: { id: true } });
    if (exists) continue;

    try {
      const ticket = await prisma.ticket.create({
        data: {
          title: `${c.name}, ${today.date}`,
          description: `Recurring check. ${describe(c)}.`,
          channel: 'SCHEDULED',
          priority: 'MEDIUM',
          status: 'TODO',
          dueDate: dubaiInstant(today.date, c.timeMin + c.slaMin),
          createdById: admin.id,
          assignedToId: c.assigneeId,
          section: (await resolveSection(prisma, { assignedToId: c.assigneeId })) ?? null,
          checkId: c.id,
          checkDate: today.date,
        },
      });
      await prisma.activityLog.create({
        data: { action: `Created by schedule: ${c.name}`, ticketId: ticket.id, performedById: admin.id },
      });
      created++;
    } catch (err) {
      if (err.code !== 'P2002') console.error('[checks] create failed', c.id, err.message);
    }
  }
  return created;
}

function startCheckSchedule(prisma) {
  const tick = () => raiseDueChecks(prisma)
    .then(n => n && console.log(`[checks] raised ${n} ticket(s)`))
    .catch(err => console.error('[checks]', err.message));
  tick();
  setInterval(tick, 60 * 1000);
}

module.exports = { raiseDueChecks, startCheckSchedule, describe, isDueToday };
