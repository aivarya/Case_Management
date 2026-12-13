// PC Health. End-user PCs enrolled by APC_Health.ps1 -Setup report themselves once a day as SYSTEM.
//
// PC side (no session, own key):
//   POST /api/pchealth/register   header X-APC-Enroll: <APC_ENROLL_CODE>  -> { key }
//   GET  /api/pchealth/script     header X-APC-Key                       -> the current script
//   POST /api/pchealth/report     header X-APC-Key                       -> stores the report
// Admin only (session). Agents see PC Health tickets as normal tickets, nothing else:
//   GET  /api/pchealth                     list: last result, Silent flag, open tickets, gaps
//   GET  /api/pchealth/assignees           who a PC Health ticket can go to (active agents and admins)
//   GET  /api/pchealth/:id                 one PC with its report history and tickets
//   PATCH /api/pchealth/:id                { departmentId, active }
//   POST /api/pchealth/:id/ticket          { checks: ['Area / Check', ...], assignedToId, comment }  one ticket for all
//   POST /api/pchealth/gaps/:ticketId      { action: 'reopen' | 'dismiss', comment }
//   POST /api/pchealth/:id/exclusions      { check: 'Area / Check', mode: 'CHANGE' | 'ALWAYS', reason }
//   DELETE /api/pchealth/:id/exclusions/:exId
//
// Ticket life: admin raises it from a flagged check, the agent fixes and closes it as normal
// (pcVerify = PENDING). The PC's next report verifies: check OK -> pcVerify OK; still not OK
// -> pcVerify GAP, flagged to the admin, who reopens it or dismisses the flag.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { requireAdmin } = require('../middleware/auth');
const { PC_HEALTH_SECTION } = require('../lib/sections');
const { rotationAssignee, autoAssignNote } = require('../lib/rotation');
const { priorityOf, shortOf, topicOf, actionOf, summaryOf, titleTopics } = require('../lib/pcchecks');
const router = express.Router();

const SILENT_DAYS = 3;
const SCRIPT_FILE = process.env.APC_SCRIPT || path.join(__dirname, '..', 'apc', 'APC_Health.ps1');
const STATUSES = ['OK', 'WARN', 'FAIL'];

const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const clip = (v, n = 200) => (v == null ? null : String(v).slice(0, n));
const checkKey = c => `${c.area} / ${c.check}`;
// pcCheck holds one "Area / Check" per line: a ticket can cover several checks.
const ticketChecks = t => (t.pcCheck || '').split('\n').filter(Boolean);
const stamp = d => d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const uaeTime = d => new Date(d).toLocaleString('en-GB', {
  timeZone: 'Asia/Dubai', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).replace(',', '');
// Adds the plain wording the PC Health page shows next to the raw check.
const REPORT_ONLY = new Set(['Security / BitLocker']);
const label = c => ({
  ...c, short: c.status === 'OK' ? c.check : shortOf(c), summary: summaryOf(c), topic: topicOf(c),
  reportOnly: REPORT_ONLY.has(checkKey(c)), priority: priorityOf(c),
});
const labelAll = list => (Array.isArray(list) ? list.map(label) : []);

// Exclusions: the admin accepts a flagged check on one PC. CHANGE holds only while the PC
// reports the same detail (a new remote tool or a new local admin brings it back); ALWAYS
// holds whatever the detail says.
const EX_MODES = ['CHANGE', 'ALWAYS'];
const EX_FIELDS = { id: true, checkKey: true, mode: true, detail: true, status: true, reason: true, createdAt: true, createdBy: { select: { name: true } } };
const covers = (x, c) => !!x && c.status !== 'OK' && (x.mode === 'ALWAYS' || (x.detail || '') === (c.detail || ''));
const exInfo = x => ({ id: x.id, mode: x.mode, reason: x.reason, detail: x.detail, by: x.createdBy?.name || null, at: x.createdAt });
// Labels the checks and marks the excluded ones. exclusionLapsed: excluded once, but the finding changed.
function withExclusions(checks, exclusions = []) {
  const byKey = new Map(exclusions.map(x => [x.checkKey, x]));
  return labelAll(checks).map(c => {
    const x = byKey.get(checkKey(c));
    if (!x || c.status === 'OK') return c;
    return covers(x, c) ? { ...c, excluded: exInfo(x) } : { ...c, exclusionLapsed: exInfo(x) };
  });
}
function tally(checks) {
  const live = checks.filter(c => !c.excluded);
  const fails = live.filter(c => c.status === 'FAIL').length;
  const warns = live.filter(c => c.status === 'WARN').length;
  return { fails, warns, result: fails ? 'FAIL' : warns ? 'WARN' : 'OK' };
}
// Pc.lastResult/lastFails/lastWarns leave out excluded checks; rerun after an exclusion changes.
async function refreshTotals(prisma, pcId) {
  const [latest, exclusions] = await Promise.all([
    prisma.pcReport.findFirst({ where: { pcId }, orderBy: { receivedAt: 'desc' }, select: { checks: true } }),
    prisma.pcExclusion.findMany({ where: { pcId } }),
  ]);
  if (!latest) return;
  const t = tally(withExclusions(latest.checks, exclusions));
  await prisma.pc.update({ where: { id: pcId }, data: { lastResult: t.result, lastFails: t.fails, lastWarns: t.warns } });
}

function sameSecret(a, b) {
  const x = Buffer.from(sha(a || '')), y = Buffer.from(sha(b || ''));
  return crypto.timingSafeEqual(x, y);
}

async function pcFromKey(req, res) {
  const key = req.get('X-APC-Key');
  if (!key || key.length < 32) { res.status(401).json({ error: 'No key' }); return null; }
  const pc = await req.prisma.pc.findFirst({ where: { keyHash: sha(key), active: true } });
  if (!pc) { res.status(401).json({ error: 'Unknown PC' }); return null; }
  return pc;
}

function isSilent(pc, now = Date.now()) {
  if (!pc.active) return false;
  const last = pc.lastReportAt || pc.enrolledAt;
  return now - new Date(last).getTime() > SILENT_DAYS * 86400000;
}

const TICKET_FIELDS = {
  id: true, title: true, status: true, pcCheck: true, pcVerify: true, pcVerifyAt: true,
  pcVerifyNote: true, createdAt: true, updatedAt: true, assignedTo: { select: { id: true, name: true } },
};

// ---------------------------------------------------------------- PC side

router.post('/register', async (req, res) => {
  const code = process.env.APC_ENROLL_CODE;
  if (!code) return res.status(503).json({ error: 'Enrolment is switched off on the server' });
  if (!sameSecret(req.get('X-APC-Enroll'), code)) return res.status(401).json({ error: 'Wrong enrolment code' });
  const b = req.body || {};
  const machineGuid = clip(b.machineGuid, 64);
  if (!machineGuid || !b.name) return res.status(400).json({ error: 'machineGuid and name are required' });
  try {
    const key = crypto.randomBytes(32).toString('hex');
    const data = {
      name: clip(b.name, 64), serial: clip(b.serial, 64), model: clip(b.model, 120),
      windows: clip(b.windows, 120), ip: clip(b.ip, 120), enrolledBy: clip(b.enrolledBy, 120),
      keyHash: sha(key), active: true,
    };
    // Enrolling again (same Windows install) replaces the key; the old one stops working.
    const pc = await req.prisma.pc.upsert({
      where: { machineGuid },
      create: { machineGuid, ...data },
      update: { ...data, enrolledAt: new Date() },
    });
    res.json({ id: pc.id, key });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/script', async (req, res) => {
  try {
    const pc = await pcFromKey(req, res);
    if (!pc) return;
    res.type('text/plain; charset=utf-8').send(fs.readFileSync(SCRIPT_FILE, 'utf8'));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Script not available' }); }
});

router.post('/report', async (req, res) => {
  const prisma = req.prisma;
  try {
    const pc = await pcFromKey(req, res);
    if (!pc) return;
    const b = req.body || {};
    const checks = (Array.isArray(b.checks) ? b.checks : []).slice(0, 100).map(c => ({
      area: clip(c.area, 40) || '', check: clip(c.check, 80) || '',
      status: STATUSES.includes(c.status) ? c.status : 'WARN', detail: clip(c.detail, 400) || '',
    }));
    if (!checks.length) return res.status(400).json({ error: 'No checks in report' });
    // The report row keeps what the PC said; the PC totals leave out the admin's exclusions.
    const fails = checks.filter(c => c.status === 'FAIL').length;
    const warns = checks.filter(c => c.status === 'WARN').length;
    const result = fails ? 'FAIL' : warns ? 'WARN' : 'OK';
    const exclusions = await prisma.pcExclusion.findMany({ where: { pcId: pc.id } });
    const exByKey = new Map(exclusions.map(x => [x.checkKey, x]));
    const eff = tally(withExclusions(checks, exclusions));
    const now = new Date();

    await prisma.pcReport.create({
      data: { pcId: pc.id, result, fails, warns, proof: clip(b.proof, 16), version: clip(b.version, 40), checks },
    });
    await prisma.pc.update({
      where: { id: pc.id },
      data: {
        lastReportAt: now, lastResult: eff.result, lastFails: eff.fails, lastWarns: eff.warns,
        ...(b.name && { name: clip(b.name, 64) }), ...(b.ip && { ip: clip(b.ip, 120) }),
        ...(b.windows && { windows: clip(b.windows, 120) }), signedIn: clip(b.signedIn, 200),
      },
    });

    // Verify tickets the agent closed since the last report. A check missing from this
    // report stays PENDING until a report that has it.
    // A ticket can cover several checks: all must be OK; any still not OK is a gap.
    const pending = await prisma.ticket.findMany({ where: { pcId: pc.id, status: 'DONE', pcVerify: 'PENDING' } });
    const byKey = new Map(checks.map(c => [checkKey(c), c]));
    let verified = 0, gaps = 0;
    for (const t of pending) {
      const found = ticketChecks(t).map(k => byKey.get(k));
      // A check the admin has excluded since is not a gap.
      const bad = found.filter(c => c && c.status !== 'OK' && !covers(exByKey.get(checkKey(c)), c));
      if (!bad.length && found.some(c => !c)) continue;
      const ok = !bad.length;
      const list = (ok ? found : bad).map(c => `${c.check}: ${c.status === 'OK' ? 'OK' : ok ? 'excluded by admin' : c.status}${c.detail && !ok ? `, ${c.detail}` : ''}`).join('; ');
      const note = `${pc.name} report on ${stamp(now)}: ${list}`;
      await prisma.ticket.update({
        where: { id: t.id },
        data: { pcVerify: ok ? 'OK' : 'GAP', pcVerifyAt: now, pcVerifyNote: clip(note, 500) },
      });
      await prisma.activityLog.create({
        data: {
          ticketId: t.id, performedById: t.assignedToId || t.createdById,
          action: ok ? `Fix confirmed by the PC: ${note}` : `Closed, but the PC still reports a problem. Flagged to admin. ${note}`,
        },
      });
      ok ? verified++ : gaps++;
    }
    res.json({ ok: true, result, verified, gaps });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// ---------------------------------------------------------------- admin side

router.get('/', requireAdmin, async (req, res) => {
  try {
    const pcs = await req.prisma.pc.findMany({
      include: {
        department: { select: { id: true, name: true } },
        reports: { orderBy: { receivedAt: 'desc' }, take: 1, select: { checks: true, receivedAt: true, proof: true } },
        tickets: {
          where: { OR: [{ status: { not: 'DONE' } }, { pcVerify: { in: ['PENDING', 'GAP'] } }] },
          select: TICKET_FIELDS,
        },
        exclusions: { select: EX_FIELDS },
      },
      orderBy: { name: 'asc' },
    });
    const now = Date.now();
    res.json(pcs.map(({ keyHash, reports, exclusions, ...pc }) => ({
      ...pc,
      silent: isSilent(pc, now),
      checks: withExclusions(reports[0]?.checks, exclusions),
      // Full list, so the page can show every exclusion across the fleet in one place.
      exclusions: exclusions.map(x => ({ ...exInfo(x), checkKey: x.checkKey, status: x.status })),
      proof: reports[0]?.proof || null,
      gaps: pc.tickets.filter(t => t.pcVerify === 'GAP').length,
    })));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/assignees', requireAdmin, async (req, res) => {
  try {
    const users = await req.prisma.user.findMany({
      where: { disabled: false, role: { in: ['ADMIN', 'AGENT'] } },
      select: { id: true, name: true, section: true },
      orderBy: { name: 'asc' },
    });
    res.json(users);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/:id', requireAdmin, async (req, res) => {
  try {
    const pc = await req.prisma.pc.findUnique({
      where: { id: Number(req.params.id) },
      include: {
        department: { select: { id: true, name: true } },
        reports: { orderBy: { receivedAt: 'desc' }, take: 30 },
        tickets: { orderBy: { createdAt: 'desc' }, take: 50, select: TICKET_FIELDS },
        exclusions: { select: EX_FIELDS, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!pc) return res.status(404).json({ error: 'PC not found' });
    const { keyHash, ...rest } = pc;
    // Each report is shown with today's exclusions; rawResult is what the PC itself said.
    const reports = rest.reports.map(r => {
      const checks = withExclusions(r.checks, pc.exclusions);
      const t = tally(checks);
      return { ...r, checks, rawResult: r.result, result: t.result, fails: t.fails, warns: t.warns };
    });
    res.json({ ...rest, reports, exclusions: pc.exclusions.map(x => ({ ...exInfo(x), checkKey: x.checkKey, status: x.status })), silent: isSilent(pc) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const { departmentId, active } = req.body || {};
  try {
    const pc = await req.prisma.pc.update({
      where: { id: Number(req.params.id) },
      data: {
        ...(departmentId !== undefined && { departmentId: departmentId ? Number(departmentId) : null }),
        ...(active !== undefined && { active: !!active }),
      },
      select: { id: true, departmentId: true, active: true },
    });
    res.json(pc);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/:id/ticket', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  const { assignedToId } = req.body || {};
  const wanted = [...new Set(Array.isArray(req.body?.checks) ? req.body.checks : req.body?.check ? [req.body.check] : [])];
  const comment = (req.body?.comment || '').trim();
  try {
    if (!wanted.length) return res.status(400).json({ error: 'Select at least one issue' });
    const pc = await prisma.pc.findUnique({
      where: { id: Number(req.params.id) },
      include: { reports: { orderBy: { receivedAt: 'desc' }, take: 1 }, exclusions: true },
    });
    if (!pc) return res.status(404).json({ error: 'PC not found' });
    const latest = pc.reports[0]?.checks || [];
    const exByKey = new Map(pc.exclusions.map(x => [x.checkKey, x]));
    const picked = [];
    for (const k of wanted) {
      const c = latest.find(x => checkKey(x) === k);
      if (!c) return res.status(400).json({ error: `${k} is not in the latest report` });
      if (c.status === 'OK') return res.status(400).json({ error: `${k} is already OK` });
      if (covers(exByKey.get(k), c)) return res.status(400).json({ error: `${k} is excluded on this PC. Remove the exclusion first.` });
      picked.push(c);
    }
    const open = await prisma.ticket.findMany({ where: { pcId: pc.id, status: { not: 'DONE' } }, select: { id: true, pcCheck: true } });
    for (const t of open) {
      const clash = ticketChecks(t).find(k => wanted.includes(k));
      if (clash) return res.status(409).json({ error: `Ticket #${t.id} is already open for ${clash}`, ticketId: t.id });
    }
    picked.sort((a, b) => (a.status === b.status ? 0 : a.status === 'FAIL' ? -1 : 1));
    const fails = picked.filter(c => c.status === 'FAIL').length;
    const autoTitle = `[PC Health] ${pc.name} · ${titleTopics([...new Set(picked.map(c => topicOf(c)))])}`;
    const title = (req.body?.title || '').trim() || autoTitle;
    const reportAt = pc.reports[0]?.receivedAt;
    const head = [pc.name, pc.model, pc.windows].filter(Boolean).join(' · ');
    const sub = [pc.signedIn && `Signed in as ${pc.signedIn}`, reportAt && `Report ${uaeTime(reportAt)} UAE time`].filter(Boolean).join(' · ');
    const items = picked.map((c, i) =>
      `${i + 1}. ${c.area} · ${shortOf(c)} [${c.status}]\n` +
      `   PC reported: ${c.detail || '(no detail)'}\n` +
      `   To do: ${actionOf(c)}`).join('\n\n');
    const description = `${head}\n${sub}\n\n${items}\n\n` +
      `Before closing, run a fresh PC Health check on the PC (admin PowerShell):\n` +
      `   Start-ScheduledTask -TaskPath '\\Acronis\\' -TaskName 'Acronis Agent Sync'\n` +
      `This sends a new report, so the fix shows up in Case Manager.`;

    let assignee = assignedToId ? Number(assignedToId) : null;
    let assigneeName = null;
    if (assignee) {
      const u = await prisma.user.findFirst({ where: { id: assignee, disabled: false, role: { in: ['ADMIN', 'AGENT'] } } });
      if (!u) return res.status(400).json({ error: 'That assignee is not an active agent' });
      assigneeName = u.name;
    }
    // No assignee picked: the PC's department decides, through the active rotation plan.
    const auto = assignee ? null : await rotationAssignee(prisma, { departmentId: pc.departmentId, section: PC_HEALTH_SECTION });
    if (auto) { assignee = auto.id; assigneeName = auto.name; }
    const ticket = await prisma.ticket.create({
      data: {
        title: clip(title, 200),
        description,
        channel: 'PC_HEALTH',
        reportedBy: 'PC Health Monitor',
        priority: fails ? 'HIGH' : 'MEDIUM',
        departmentId: pc.departmentId,
        createdById: me,
        assignedToId: assignee,
        // Due 24 hours after it is assigned, so nobody has to set it by hand (changing it later asks for a reason).
        dueDate: assignee ? new Date(Date.now() + 24 * 3600 * 1000) : null,
        // Always Endpoint Support, whoever it goes to; the agent can change it on the ticket.
        section: PC_HEALTH_SECTION,
        pcId: pc.id,
        pcCheck: picked.map(checkKey).join('\n'),
      },
    });
    const n = picked.length;
    await prisma.activityLog.create({
      data: {
        ticketId: ticket.id, performedById: me,
        action: `Created from PC Health (${pc.name}). ${n} finding${n > 1 ? 's' : ''} linked${auto ? ` · ${autoAssignNote(auto)}` : assigneeName ? ` · Assigned to ${assigneeName}` : ''}`,
      },
    });
    if (comment) await prisma.comment.create({ data: { ticketId: ticket.id, authorId: me, body: comment.slice(0, 4000) } });
    res.json(ticket);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/:id/exclusions', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  const key = String(req.body?.check || '');
  const mode = EX_MODES.includes(req.body?.mode) ? req.body.mode : 'CHANGE';
  const reason = (req.body?.reason || '').trim();
  try {
    if (!reason) return res.status(400).json({ error: 'Say why this is excluded' });
    const pc = await prisma.pc.findUnique({
      where: { id: Number(req.params.id) },
      include: { reports: { orderBy: { receivedAt: 'desc' }, take: 1, select: { checks: true } } },
    });
    if (!pc) return res.status(404).json({ error: 'PC not found' });
    const c = (pc.reports[0]?.checks || []).find(x => checkKey(x) === key);
    if (!c) return res.status(400).json({ error: `${key} is not in the latest report` });
    if (c.status === 'OK') return res.status(400).json({ error: `${key} is OK, nothing to exclude` });
    const data = { mode, detail: c.detail || '', status: c.status, reason: reason.slice(0, 500), createdById: me, createdAt: new Date() };
    const x = await prisma.pcExclusion.upsert({
      where: { pcId_checkKey: { pcId: pc.id, checkKey: key } },
      create: { pcId: pc.id, checkKey: key, ...data },
      update: data,
    });
    await refreshTotals(prisma, pc.id);
    res.json(x);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.delete('/:id/exclusions/:exId', requireAdmin, async (req, res) => {
  try {
    const pcId = Number(req.params.id);
    const { count } = await req.prisma.pcExclusion.deleteMany({ where: { id: Number(req.params.exId), pcId } });
    if (!count) return res.status(404).json({ error: 'Exclusion not found' });
    await refreshTotals(req.prisma, pcId);
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/gaps/:ticketId', requireAdmin, async (req, res) => {
  const prisma = req.prisma, me = req.session.userId;
  const { action } = req.body || {};
  const comment = (req.body?.comment || '').trim();
  try {
    const t = await prisma.ticket.findUnique({ where: { id: Number(req.params.ticketId) } });
    if (!t || !t.pcId || t.pcVerify !== 'GAP') return res.status(404).json({ error: 'No flagged PC Health ticket with that number' });
    if (action === 'reopen') {
      await prisma.ticket.update({ where: { id: t.id }, data: { status: 'TODO', pcVerify: null, pcVerifyAt: null } });
      await prisma.activityLog.create({ data: { ticketId: t.id, performedById: me, action: `Reopened by admin: the PC still reports the problem after the close (${t.pcVerifyNote || ''})` } });
    } else if (action === 'dismiss') {
      if (!comment) return res.status(400).json({ error: 'Say why the gap is accepted' });
      await prisma.ticket.update({ where: { id: t.id }, data: { pcVerify: 'DISMISSED' } });
      await prisma.activityLog.create({ data: { ticketId: t.id, performedById: me, action: 'Admin accepted the gap and cleared the flag' } });
    } else {
      return res.status(400).json({ error: 'action must be reopen or dismiss' });
    }
    if (comment) await prisma.comment.create({ data: { ticketId: t.id, authorId: me, body: comment.slice(0, 4000) } });
    res.json({ ok: true });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
// Shared with the daily report so it counts priorities, exclusions and silence the same way.
module.exports.withExclusions = withExclusions;
module.exports.isSilent = isSilent;
