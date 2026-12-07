const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { other, validDays, boundaries, getState } = require('../lib/rotation');

const router = express.Router();
const AGENT = { id: true, name: true };

async function overview(prisma, me) {
  const [state, departments, agents, history] = await Promise.all([
    getState(prisma),
    prisma.department.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, code: true, userCount: true, rotation: { select: { planAId: true, planBId: true } } },
    }),
    prisma.user.findMany({ where: { disabled: false, role: { in: ['ADMIN', 'AGENT'] } }, select: AGENT, orderBy: { name: 'asc' } }),
    prisma.rotationLog.findMany({ orderBy: { createdAt: 'desc' }, take: 50, include: { performedBy: { select: AGENT } } }),
  ]);
  const rows = departments.map(d => ({
    id: d.id, name: d.name, code: d.code, userCount: d.userCount,
    planAId: d.rotation?.planAId ?? null, planBId: d.rotation?.planBId ?? null,
  }));
  const { next } = boundaries(state.switchDays);
  // Users and departments per agent in each plan, for the split.
  const split = {};
  for (const plan of ['A', 'B']) {
    const key = plan === 'A' ? 'planAId' : 'planBId';
    const total = rows.reduce((s, r) => s + r.userCount, 0);
    split[plan] = agents.map(a => {
      const mine = rows.filter(r => r[key] === a.id);
      const users = mine.reduce((s, r) => s + r.userCount, 0);
      return { userId: a.id, name: a.name, departments: mine.length, users, pct: total ? Math.round((users / total) * 1000) / 10 : 0 };
    }).filter(x => x.departments);
    split[plan].push({ userId: null, name: 'Nobody', departments: rows.filter(r => !r[key]).length, users: rows.filter(r => !r[key]).reduce((s, r) => s + r.userCount, 0), pct: null });
  }
  const activeKey = state.activePlan === 'B' ? 'planBId' : 'planAId';
  return {
    activePlan: state.activePlan,
    switchDays: state.switchDays,
    paused: state.paused,
    skipNext: state.skipNext,
    nextSwitch: state.paused ? null : next,
    departments: rows,
    agents,
    split,
    mine: rows.filter(r => r[activeKey] === me).map(r => r.name),
    history,
  };
}

// Everyone signed in can see it (agents get their own departments from "mine").
router.get('/', requireAuth, async (req, res) => {
  try { res.json(await overview(req.prisma, req.session.userId)); } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

const log = (prisma, me, data) => prisma.rotationLog.create({ data: { ...data, performedById: me } });

// PATCH /api/rotation/departments/:id  { planAId, planBId, userCount }
router.patch('/departments/:id', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, id = Number(req.params.id);
  const has = k => Object.prototype.hasOwnProperty.call(req.body || {}, k);
  try {
    const dept = await prisma.department.findUnique({ where: { id }, include: { rotation: true } });
    if (!dept) return res.status(404).json({ error: 'Department not found' });
    const agentOk = async v => !v || !!(await prisma.user.findFirst({ where: { id: Number(v), disabled: false, role: { in: ['ADMIN', 'AGENT'] } } }));
    const changes = [];
    const data = {};
    for (const [k, label] of [['planAId', 'Plan A'], ['planBId', 'Plan B']]) {
      if (!has(k)) continue;
      const v = req.body[k] ? Number(req.body[k]) : null;
      if (!(await agentOk(v))) return res.status(400).json({ error: `${label}: that person is not an active agent` });
      if (v !== (dept.rotation?.[k] ?? null)) { data[k] = v; changes.push(label); }
    }
    if (has('userCount')) {
      const n = Number(req.body.userCount);
      if (!Number.isInteger(n) || n < 0 || n > 100000) return res.status(400).json({ error: 'Users must be a whole number, 0 or more' });
      if (n !== dept.userCount) { await prisma.department.update({ where: { id }, data: { userCount: n } }); changes.push(`users ${dept.userCount} to ${n}`); }
    }
    if (Object.keys(data).length) {
      await prisma.deptRotation.upsert({ where: { departmentId: id }, update: data, create: { departmentId: id, planAId: null, planBId: null, ...data } });
    }
    if (changes.length) {
      const names = Object.values(data).filter(Boolean);
      const people = names.length ? await prisma.user.findMany({ where: { id: { in: names } }, select: AGENT }) : [];
      const nameOf = v => (v ? people.find(p => p.id === v)?.name : 'nobody');
      const detail = changes.map(c => (c === 'Plan A' ? `Plan A to ${nameOf(data.planAId)}` : c === 'Plan B' ? `Plan B to ${nameOf(data.planBId)}` : c));
      await log(prisma, me, { action: 'EDIT', note: `${dept.name}: ${detail.join(', ')}` });
    }
    res.json(await overview(prisma, me));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/rotation/switch  Switch plans now. Open tickets stay with their agent.
router.post('/switch', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  try {
    const state = await getState(prisma);
    const to = other(state.activePlan);
    await prisma.rotationState.update({ where: { id: 1 }, data: { activePlan: to } });
    await log(prisma, me, { action: 'SWITCH', fromPlan: state.activePlan, toPlan: to, note: 'Switched by admin' });
    res.json(await overview(prisma, me));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/rotation/skip  { skip: true|false }  Skip (or un-skip) the next scheduled switch.
router.post('/skip', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, skip = !!req.body?.skip;
  try {
    const state = await getState(prisma);
    if (state.skipNext !== skip) {
      await prisma.rotationState.update({ where: { id: 1 }, data: { skipNext: skip } });
      await log(prisma, me, { action: 'SCHEDULE', note: skip ? 'Next scheduled switch will be skipped' : 'Skip cancelled: next switch will happen' });
    }
    res.json(await overview(prisma, me));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/rotation/pause  { paused: true|false }
router.post('/pause', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, paused = !!req.body?.paused;
  try {
    const state = await getState(prisma);
    if (state.paused !== paused) {
      // Resuming starts from the next date; switch dates passed while paused are not caught up.
      const { last } = boundaries(state.switchDays);
      await prisma.rotationState.update({ where: { id: 1 }, data: { paused, ...(!paused && { lastBoundary: last }) } });
      await log(prisma, me, { action: paused ? 'PAUSED' : 'RESUMED', note: paused ? `Rotation paused on Plan ${state.activePlan}` : `Rotation resumed on Plan ${state.activePlan}` });
    }
    res.json(await overview(prisma, me));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// PATCH /api/rotation/schedule  { days: [1, 15] }  Days of the month, 1 to 28.
router.patch('/schedule', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  const days = validDays(req.body?.days);
  try {
    if (!days.length || days.length !== (req.body?.days || []).length) return res.status(400).json({ error: 'Pick one or more days between 1 and 28, each once' });
    const state = await getState(prisma);
    if (days.join(',') !== validDays(state.switchDays).join(',')) {
      // The new days count from now: a date that is already past does not trigger a switch.
      const { last } = boundaries(days);
      await prisma.rotationState.update({ where: { id: 1 }, data: { switchDays: days, lastBoundary: last } });
      await log(prisma, me, { action: 'SCHEDULE', note: `Switch days changed from ${validDays(state.switchDays).join(' and ')} to ${days.join(' and ')}` });
    }
    res.json(await overview(prisma, me));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
