// Recurring checks: admin schedule CRUD. Mounted at /api/checks.
const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { describe } = require('../lib/checks');
const router = express.Router();

const include = { assignee: { select: { id: true, name: true } } };

function clean(body) {
  const name = (body.name || '').trim();
  const freq = body.freq === 'MONTHLY' ? 'MONTHLY' : 'DAYS';
  const days = [...new Set((body.days || []).map(Number).filter(d => d >= 0 && d <= 6))].sort();
  const monthDay = Math.min(28, Math.max(1, parseInt(body.monthDay, 10) || 1));
  const timeMin = parseInt(body.timeMin, 10);
  const slaMin = parseInt(body.slaMin, 10);
  if (!name) return { error: 'Give the check a name' };
  if (freq === 'DAYS' && !days.length) return { error: 'Pick at least one day' };
  if (!(timeMin >= 0 && timeMin < 1440)) return { error: 'Pick a valid time' };
  if (!(slaMin >= 15 && slaMin <= 1440)) return { error: 'Pick a valid SLA' };
  return {
    data: {
      name, freq, days, monthDay, timeMin, slaMin,
      kind: body.kind === 'SCALES' ? 'SCALES' : 'GENERIC',
      escalate: body.escalate !== false,
      active: body.active !== false,
      assigneeId: body.assigneeId ? Number(body.assigneeId) : null,
    },
  };
}

// GET /api/checks  (agents can read, to see what is scheduled)
router.get('/', requireAuth, async (req, res) => {
  try {
    const checks = await req.prisma.recurringCheck.findMany({ include, orderBy: { id: 'asc' } });
    res.json(checks.map(c => ({ ...c, summary: describe(c) })));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/', requireAdmin, async (req, res) => {
  const { data, error } = clean(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const c = await req.prisma.recurringCheck.create({ data, include });
    res.status(201).json({ ...c, summary: describe(c) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// Changes apply from the next ticket; tickets already raised keep their due time.
router.patch('/:id', requireAdmin, async (req, res) => {
  const { data, error } = clean(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const c = await req.prisma.recurringCheck.update({ where: { id: Number(req.params.id) }, data, include });
    res.json({ ...c, summary: describe(c) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await req.prisma.recurringCheck.delete({ where: { id: Number(req.params.id) } });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
