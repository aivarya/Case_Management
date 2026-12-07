// Start / pause / finish timer on a ticket, plus time added by hand.
// Mounted under /api/tickets.
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { PAUSE_REASONS, resolutionProblem, timerState } = require('../lib/worktime');
const { resolveSection } = require('../lib/sections');
const router = express.Router();

const SCALE_WORDS = { ok: 'synced to all scales', pushed: 'pushed manually, now OK', failed: 'push failed' };

async function log(prisma, ticketId, userId, action) {
  await prisma.activityLog.create({ data: { action, ticketId, performedById: userId } });
}

async function loadTicket(req, res) {
  const ticket = await req.prisma.ticket.findUnique({
    where: { id: Number(req.params.id) },
    include: { check: true },
  });
  if (!ticket) { res.status(404).json({ error: 'Ticket not found' }); return null; }
  const isAdmin = req.session.role === 'ADMIN';
  const mine = ticket.assignedToId === req.session.userId;
  const openCheck = ticket.checkId && !ticket.assignedToId;
  if (!isAdmin && !mine && !openCheck) { res.status(403).json({ error: 'This ticket is assigned to someone else' }); return null; }
  return ticket;
}

// Close every open entry for a ticket at `at`.
async function closeOpen(prisma, ticketId, at) {
  await prisma.timeEntry.updateMany({ where: { ticketId, endedAt: null }, data: { endedAt: at } });
}

async function stateOf(prisma, ticketId) {
  const entries = await prisma.timeEntry.findMany({ where: { ticketId }, orderBy: { startedAt: 'asc' } });
  return timerState(entries);
}

// GET /api/tickets/:id/timer
router.get('/:id/timer', requireAuth, async (req, res) => {
  try {
    const ticket = await loadTicket(req, res);
    if (!ticket) return;
    res.json(await stateOf(req.prisma, ticket.id));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tickets/:id/start  (also used to resume)
router.post('/:id/start', requireAuth, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, now = new Date();
  try {
    const ticket = await loadTicket(req, res);
    if (!ticket) return;
    if (ticket.status === 'DONE') return res.status(400).json({ error: 'This ticket is already done' });

    // One running timer per person: anything else they had running is paused as Interrupted.
    const running = await prisma.timeEntry.findMany({ where: { userId: me, endedAt: null, kind: 'WORK', NOT: { ticketId: ticket.id } } });
    for (const r of running) {
      await prisma.timeEntry.update({ where: { id: r.id }, data: { endedAt: now } });
      await prisma.timeEntry.create({ data: { kind: 'WAIT', reason: 'Interrupted', startedAt: now, ticketId: r.ticketId, userId: me } });
      await log(prisma, r.ticketId, me, `Paused: Interrupted (started #${ticket.id})`);
    }

    const before = await stateOf(prisma, ticket.id);
    if (before.state === 'RUNNING') return res.json(before);
    await closeOpen(prisma, ticket.id, now);
    await prisma.timeEntry.create({ data: { kind: 'WORK', startedAt: now, ticketId: ticket.id, userId: me } });
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: 'IN_PROGRESS',
        ...(!ticket.assignedToId && { assignedToId: me }),
        ...(!ticket.assignedToId && { section: (await resolveSection(prisma, { assignedToId: me }, ticket)) ?? ticket.section }),
      },
    });
    await log(prisma, ticket.id, me, before.state === 'PAUSED' ? `Resumed (was: ${before.reason})` : 'Started');
    res.json(await stateOf(prisma, ticket.id));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tickets/:id/pause { reason }
router.post('/:id/pause', requireAuth, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, now = new Date();
  const { reason } = req.body;
  if (!PAUSE_REASONS.includes(reason)) return res.status(400).json({ error: 'Pick why the work is paused' });
  try {
    const ticket = await loadTicket(req, res);
    if (!ticket) return;
    const before = await stateOf(prisma, ticket.id);
    if (before.state !== 'RUNNING') return res.status(400).json({ error: 'The timer is not running' });
    await closeOpen(prisma, ticket.id, now);
    await prisma.timeEntry.create({ data: { kind: 'WAIT', reason, startedAt: now, ticketId: ticket.id, userId: me } });
    await log(prisma, ticket.id, me, `Paused: ${reason}`);
    res.json(await stateOf(prisma, ticket.id));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tickets/:id/finish { resolution } or, for a scale check, { checkResult }
router.post('/:id/finish', requireAuth, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId, now = new Date();
  let { resolution, checkResult } = req.body;
  try {
    const ticket = await loadTicket(req, res);
    if (!ticket) return;
    if (ticket.status === 'DONE') return res.status(400).json({ error: 'This ticket is already done' });
    let followUp = null;
    if (ticket.check && ticket.check.kind === 'SCALES') {
      const r = checkResult || {};
      const off = Math.max(0, parseInt(r.offline, 10) || 0);
      const recipes = SCALE_WORDS[r.recipes] ? r.recipes : null;
      const arabic = SCALE_WORDS[r.arabic] ? r.arabic : null;
      const remarks = (r.remarks || '').trim();
      if (!recipes || !arabic) return res.status(400).json({ error: 'Answer the recipes and Arabic content questions' });
      const problem = off > 0 || recipes === 'failed' || arabic === 'failed';
      if (problem && remarks.length < 10) return res.status(400).json({ error: 'Something is offline or failed: say which scales and what you tried in the remarks' });
      checkResult = { offline: off, recipes, arabic, remarks };
      resolution = `${off ? off + ' scale(s) newly offline' : 'All scales online'}. Recipes ${SCALE_WORDS[recipes]}, Arabic content ${SCALE_WORDS[arabic]}.` + (remarks ? ` Remarks: ${remarks}` : '');
      if (problem) followUp = { off, recipes, arabic, remarks };
    } else if (ticket.checkId) {
      // Simple check: a short note of what was found is enough.
      if (!(resolution || '').trim()) return res.status(400).json({ error: 'Write what you checked and what you found' });
      checkResult = null;
    } else {
      const problem = resolutionProblem(resolution);
      if (problem) {
        await log(prisma, ticket.id, me, `Close blocked: resolution "${(resolution || '').trim().slice(0, 40)}"`);
        return res.status(400).json({ error: problem });
      }
      checkResult = undefined;
    }

    await closeOpen(prisma, ticket.id, now);
    await prisma.ticket.update({
      where: { id: ticket.id },
      data: {
        status: 'DONE', resolution: resolution.trim(),
        ...(checkResult !== undefined && { checkResult }),
        ...(ticket.pcId && ticket.pcCheck && { pcVerify: 'PENDING', pcVerifyAt: null, pcVerifyNote: null }),
        ...(!ticket.assignedToId && { assignedToId: me }),
        ...(!ticket.assignedToId && { section: (await resolveSection(prisma, { assignedToId: me }, ticket)) ?? ticket.section }),
      },
    });
    await log(prisma, ticket.id, me, 'Finished');

    let followUpId = null;
    if (followUp) {
      const parts = [];
      if (followUp.off) parts.push(`${followUp.off} scale(s) offline`);
      if (followUp.recipes === 'failed') parts.push('recipe push failed');
      if (followUp.arabic === 'failed') parts.push('Arabic content push failed');
      const t = await prisma.ticket.create({
        data: {
          title: `Scale follow-up: ${parts.join(', ')}`,
          description: `Raised from ${ticket.title} (#${ticket.id}).\n\nRemarks: ${followUp.remarks}`,
          channel: 'SELF', priority: 'HIGH', status: 'TODO',
          createdById: me, assignedToId: me,
          section: (await resolveSection(prisma, { assignedToId: me })) ?? ticket.section ?? null,
        },
      });
      await log(prisma, t.id, me, `Created from scale check #${ticket.id}`);
      await log(prisma, ticket.id, me, `Follow-up ticket #${t.id} raised`);
      followUpId = t.id;
    }
    res.json({ ok: true, followUpId, timer: await stateOf(prisma, ticket.id) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/tickets/:id/time { minutes, note }  time worked but not timed
router.post('/:id/time', requireAuth, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  const minutes = parseInt(req.body.minutes, 10);
  const note = (req.body.note || '').trim();
  if (!(minutes > 0 && minutes <= 600)) return res.status(400).json({ error: 'Enter between 1 and 600 minutes' });
  if (note.length < 5) return res.status(400).json({ error: 'Say why the time was not timed' });
  try {
    const ticket = await loadTicket(req, res);
    if (!ticket) return;
    const end = new Date();
    const start = new Date(end.getTime() - minutes * 60000);
    await prisma.timeEntry.create({ data: { kind: 'WORK', manual: true, note, startedAt: start, endedAt: end, ticketId: ticket.id, userId: me } });
    await log(prisma, ticket.id, me, `Added ${minutes} min by hand: ${note}`);
    res.json(await stateOf(prisma, ticket.id));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
