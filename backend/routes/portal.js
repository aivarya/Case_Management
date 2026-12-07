const express = require('express');
const { requirePortal } = require('../middleware/auth');
const { rotationAssignee, autoAssignNote } = require('../lib/rotation');
const router = express.Router();

// Every route here is for a department portal login and is scoped to its department.
router.use(requirePortal);

const PORTAL_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH'];
const clean = v => (typeof v === 'string' ? v.trim() : '') || null;

const TICKET_VIEW = {
  id: true, title: true, description: true, status: true, priority: true, channel: true,
  reportedBy: true, resolution: true, createdAt: true, updatedAt: true,
  assignedTo: { select: { name: true } },
  contact: { select: { id: true, name: true } },
};

const STATUS_WORDS = { TODO: 'To do', IN_PROGRESS: 'In progress', IN_REVIEW: 'Being checked', DONE: 'Done' };
const URGENCY_WORDS = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', CRITICAL: 'Critical' };
const dayOf = s => {
  const d = new Date(`${s}T00:00:00Z`);
  return isNaN(d) ? s : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

// Turns one activity log row into a line the department can read, or null to keep it internal
// (due date reasons, time added by hand, blocked closes, breaks and interruptions).
function historyLine(action, who) {
  let m;
  if ((m = action.match(/^Ticket raised in the portal by (.+)$/))) return `Raised by ${m[1]}`;
  if (action === 'Ticket created') return 'Ticket logged by IT';
  if ((m = action.match(/^Reassigned from (.+) to (.+)$/))) {
    if (m[2] === 'nobody') return 'Back in the IT queue';
    return m[1] === 'nobody' ? `Picked up by ${m[2]}` : `Passed to ${m[2]}`;
  }
  if ((m = action.match(/^Status changed from \w+ to (\w+)$/))) return `Status: ${STATUS_WORDS[m[1]] || m[1]}`;
  if ((m = action.match(/^Priority changed from \w+ to (\w+)$/))) return `Urgency changed to ${URGENCY_WORDS[m[1]] || m[1]}`;
  if ((m = action.match(/^Due date set to (\S+)$/)) || (m = action.match(/^Due date changed from \S+ to (\S+?)\./))) {
    return m[1] === 'none' ? 'Target date removed' : `Target date: ${dayOf(m[1])}`;
  }
  if (action === 'Started') return `${who} started work`;
  if (action.startsWith('Resumed')) return `${who} resumed work`;
  if ((m = action.match(/^Paused: (Waiting on .+)$/))) return m[1] === 'Waiting on user' ? 'Waiting on you' : m[1];
  if (action === 'Finished') return `Fixed and closed by ${who}`;
  return null;
}

// Loads a ticket only if it belongs to the caller's department.
async function ownTicket(req, id) {
  const ticket = await req.prisma.ticket.findUnique({ where: { id: Number(id) }, select: { id: true, departmentId: true } });
  return ticket && ticket.departmentId === req.portalUser.departmentId ? ticket : null;
}

// ---- Contacts ----

router.get('/contacts', async (req, res) => {
  try {
    res.json(await req.prisma.contact.findMany({
      where: { departmentId: req.portalUser.departmentId, active: true },
      orderBy: { name: 'asc' },
    }));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.post('/contacts', async (req, res) => {
  const name = clean(req.body.name);
  const mobile = clean(req.body.mobile);
  if (!name || !mobile) return res.status(400).json({ error: 'Name and mobile are required' });
  try {
    const contact = await req.prisma.contact.create({
      data: { name, mobile, role: clean(req.body.role), email: clean(req.body.email), departmentId: req.portalUser.departmentId },
    });
    res.status(201).json(contact);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// PATCH /api/portal/contacts/:id  { name?, role?, mobile?, email?, active? }  (active:false removes it)
router.patch('/contacts/:id', async (req, res) => {
  try {
    const contact = await req.prisma.contact.findUnique({ where: { id: Number(req.params.id) } });
    if (!contact || contact.departmentId !== req.portalUser.departmentId) return res.status(404).json({ error: 'Contact not found' });
    const data = {};
    for (const k of ['name', 'mobile']) {
      if (req.body[k] !== undefined) {
        data[k] = clean(req.body[k]);
        if (!data[k]) return res.status(400).json({ error: 'Name and mobile are required' });
      }
    }
    for (const k of ['role', 'email']) if (req.body[k] !== undefined) data[k] = clean(req.body[k]);
    if (req.body.active !== undefined) data.active = !!req.body.active;
    res.json(await req.prisma.contact.update({ where: { id: contact.id }, data }));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// ---- Tickets ----

router.get('/tickets', async (req, res) => {
  try {
    res.json(await req.prisma.ticket.findMany({
      where: { departmentId: req.portalUser.departmentId },
      select: { ...TICKET_VIEW, _count: { select: { comments: true } } },
      orderBy: { createdAt: 'desc' },
    }));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/portal/tickets  { title, description, contactId, priority }
router.post('/tickets', async (req, res) => {
  const title = clean(req.body.title);
  if (!title) return res.status(400).json({ error: 'Please say what the problem is' });
  const priority = PORTAL_PRIORITIES.includes(req.body.priority) ? req.body.priority : 'MEDIUM';

  try {
    const contact = await req.prisma.contact.findUnique({ where: { id: Number(req.body.contactId) || 0 } });
    if (!contact || !contact.active || contact.departmentId !== req.portalUser.departmentId) {
      return res.status(400).json({ error: 'Please choose your name from the list' });
    }
    const auto = await rotationAssignee(req.prisma, { departmentId: req.portalUser.departmentId });
    const home = auto ? await req.prisma.user.findUnique({ where: { id: auto.id }, select: { section: true } }) : null;
    const ticket = await req.prisma.ticket.create({
      data: {
        title,
        description: clean(req.body.description),
        channel: 'PORTAL',
        priority,
        status: 'TODO',
        departmentId: req.portalUser.departmentId,
        contactId: contact.id,
        reportedBy: contact.name,
        createdById: req.portalUser.id,
        assignedToId: auto ? auto.id : null,
        section: home?.section || null,
      },
      select: TICKET_VIEW,
    });
    await req.prisma.activityLog.create({
      data: { action: `Ticket raised in the portal by ${contact.name}${auto ? ` · ${autoAssignNote(auto)}` : ''}`, ticketId: ticket.id, performedById: req.portalUser.id },
    });
    res.status(201).json(ticket);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

router.get('/tickets/:id', async (req, res) => {
  try {
    if (!(await ownTicket(req, req.params.id))) return res.status(404).json({ error: 'Ticket not found' });
    const ticket = await req.prisma.ticket.findUnique({
      where: { id: Number(req.params.id) },
      select: {
        ...TICKET_VIEW,
        dueDate: true,
        comments: { select: { id: true, body: true, createdAt: true, author: { select: { name: true, role: true } } }, orderBy: { createdAt: 'asc' } },
        activityLog: { select: { id: true, action: true, createdAt: true, performedBy: { select: { name: true } } }, orderBy: { createdAt: 'asc' } },
      },
    });
    const { activityLog, ...rest } = ticket;
    const history = activityLog
      .map(a => ({ id: a.id, at: a.createdAt, text: historyLine(a.action, a.performedBy?.name || 'IT') }))
      .filter(h => h.text);
    res.json({ ...rest, history });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

// POST /api/portal/tickets/:id/comments  { body, contactId }
// The login is shared, so the comment is signed with the name the person picks.
router.post('/tickets/:id/comments', async (req, res) => {
  const body = clean(req.body.body);
  if (!body) return res.status(400).json({ error: 'Comment is empty' });
  try {
    const ticket = await ownTicket(req, req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    const contact = req.body.contactId
      ? await req.prisma.contact.findUnique({ where: { id: Number(req.body.contactId) } })
      : null;
    const signed = contact && contact.departmentId === req.portalUser.departmentId ? `${contact.name}: ${body}` : body;
    const comment = await req.prisma.comment.create({
      data: { body: signed, ticketId: ticket.id, authorId: req.portalUser.id },
      select: { id: true, body: true, createdAt: true, author: { select: { name: true, role: true } } },
    });
    await req.prisma.ticket.update({ where: { id: ticket.id }, data: { updatedAt: new Date() } });
    res.status(201).json(comment);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Server error' }); }
});

module.exports = router;
