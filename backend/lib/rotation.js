// Agent rotation between Plan A and Plan B.
// New tickets that have a department and no assignee go to the department's owner in the
// active plan. ERP and E-Com work stays outside the rotation (Santhosh and Thahir).
// Plans switch on the configured days of the month at 00:00 Dubai time (UTC+4, no DST).

const DUBAI_OFFSET_MS = 4 * 3600 * 1000;
const OUTSIDE_ROTATION = ['ERP', 'ECOM'];
const other = p => (p === 'A' ? 'B' : 'A');
const validDays = days => [...new Set((days || []).map(Number))].filter(d => Number.isInteger(d) && d >= 1 && d <= 28).sort((a, b) => a - b);

// Midnight Dubai on y/m/d, as a UTC Date.
const dubaiMidnight = (y, m, d) => new Date(Date.UTC(y, m, d) - DUBAI_OFFSET_MS);

// Scheduled switch times around `now`: the latest one at or before now, and the first after.
function boundaries(days, now = new Date()) {
  days = validDays(days);
  if (!days.length) return { last: null, next: null };
  const local = new Date(now.getTime() + DUBAI_OFFSET_MS);
  const y = local.getUTCFullYear(), m = local.getUTCMonth();
  const all = [];
  for (let k = -1; k <= 1; k++) for (const d of days) all.push(dubaiMidnight(y, m + k, d));
  all.sort((a, b) => a - b);
  let last = null, next = null;
  for (const t of all) {
    if (t <= now) last = t;
    else if (!next) next = t;
  }
  return { last, next };
}

async function getState(prisma) {
  return prisma.rotationState.upsert({ where: { id: 1 }, update: {}, create: { id: 1 } });
}

// The agent a new ticket should go to, or null. Never overrides an assignee that was chosen.
async function rotationAssignee(prisma, { departmentId, section }) {
  if (!departmentId || OUTSIDE_ROTATION.includes(section)) return null;
  const [state, row] = await Promise.all([
    getState(prisma),
    prisma.deptRotation.findUnique({
      where: { departmentId: Number(departmentId) },
      include: { department: { select: { name: true } } },
    }),
  ]);
  if (!row) return null;
  const userId = state.activePlan === 'B' ? row.planBId : row.planAId;
  if (!userId) return null;
  const user = await prisma.user.findFirst({ where: { id: userId, disabled: false, role: { in: ['ADMIN', 'AGENT'] } }, select: { id: true, name: true } });
  if (!user) return null;
  return { id: user.id, name: user.name, plan: state.activePlan, department: row.department.name };
}

const autoAssignNote = a => `Auto-assigned to ${a.name} (Rotation Plan ${a.plan}: ${a.department})`;

// Runs the scheduled switch if a switch time has passed since the last one dealt with.
// Several missed dates (server down) produce one switch, not one per date.
async function runSchedule(prisma, now = new Date()) {
  const state = await getState(prisma);
  const { last } = boundaries(state.switchDays, now);
  if (!last) return null;
  if (!state.lastBoundary) {
    await prisma.rotationState.update({ where: { id: 1 }, data: { lastBoundary: last } });
    return null;
  }
  if (last <= state.lastBoundary) return null;
  const when = last.toISOString();
  if (state.paused) {
    await prisma.rotationState.update({ where: { id: 1 }, data: { lastBoundary: last } });
    await prisma.rotationLog.create({ data: { action: 'SKIPPED', fromPlan: state.activePlan, toPlan: state.activePlan, note: `Scheduled switch not done: rotation is paused (${when})` } });
    return 'paused';
  }
  if (state.skipNext) {
    await prisma.rotationState.update({ where: { id: 1 }, data: { lastBoundary: last, skipNext: false } });
    await prisma.rotationLog.create({ data: { action: 'SKIPPED', fromPlan: state.activePlan, toPlan: state.activePlan, note: `Scheduled switch skipped by admin (${when})` } });
    return 'skipped';
  }
  const to = other(state.activePlan);
  await prisma.rotationState.update({ where: { id: 1 }, data: { lastBoundary: last, activePlan: to } });
  await prisma.rotationLog.create({ data: { action: 'SWITCH', fromPlan: state.activePlan, toPlan: to, note: 'Scheduled switch' } });
  return 'switched';
}

function startRotationSchedule(prisma) {
  const tick = () => runSchedule(prisma).catch(err => console.error('[rotation]', err.message));
  tick();
  setInterval(tick, 5 * 60 * 1000);
}

module.exports = { OUTSIDE_ROTATION, other, validDays, boundaries, getState, rotationAssignee, autoAssignNote, runSchedule, startRotationSchedule };
