const express = require('express');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { resolutionProblem, timerState } = require('../lib/worktime');
const { resolveSection, SECTION_LABEL } = require('../lib/sections');
const { rotationAssignee, autoAssignNote } = require('../lib/rotation');

const CHANNELS = ['CALL', 'WALK_IN', 'WHATSAPP', 'EMAIL', 'SELF', 'SCHEDULED', 'PORTAL', 'PC_HEALTH'];
const channelOf = c => (CHANNELS.includes(c) ? c : null);
const router = express.Router();

const PEOPLE = {
  createdBy: { select: { id: true, name: true, email: true, role: true } },
  assignedTo: { select: { id: true, name: true, email: true } },
  department: { select: { id: true, name: true } },
  deptSection: { select: { id: true, name: true } },
  contact: { select: { id: true, name: true, role: true, mobile: true, email: true, active: true } },
};

// Works out departmentId, contactId and reportedBy from what the form sent. Picking a
// contact fills Reported By with their name and, if no department was chosen, theirs.
async function linkFields(prisma, body, existing = {}) {
  const out = {};
  const has = k => Object.prototype.hasOwnProperty.call(body, k);
  if (has('departmentId')) out.departmentId = body.departmentId ? Number(body.departmentId) : null;
  if (has('contactId')) out.contactId = body.contactId ? Number(body.contactId) : null;

  const contactId = has('contactId') ? out.contactId : existing.contactId;
  if (has('contactId') && contactId) {
    const contact = await prisma.contact.findUnique({ where: { id: contactId } });
    if (!contact) throw Object.assign(new Error('Contact not found'), { status: 400 });
    const deptId = has('departmentId') ? out.departmentId : existing.departmentId;
    if (deptId && deptId !== contact.departmentId) {
      throw Object.assign(new Error('That contact belongs to another department'), { status: 400 });
    }
    out.departmentId = contact.departmentId;
    out.reportedBy = contact.name;
  } else if (has('departmentId') && !has('contactId') && existing.contactId) {
    // Department changed without a new contact: drop a contact from the old department.
    const contact = await prisma.contact.findUnique({ where: { id: existing.contactId } });
    if (contact && contact.departmentId !== out.departmentId) out.contactId = null;
  }

  // Dept section must be one the department uses. A department change drops a section that no longer fits.
  if (has('deptSectionId')) out.deptSectionId = body.deptSectionId ? Number(body.deptSectionId) : null;
  const deptNow = 'departmentId' in out ? out.departmentId : existing.departmentId;
  const secNow = 'deptSectionId' in out ? out.deptSectionId : existing.deptSectionId;
  if (secNow && ('deptSectionId' in out || 'departmentId' in out)) {
    const fits = deptNow && await prisma.departmentSection.findUnique({
      where: { departmentId_sectionId: { departmentId: deptNow, sectionId: secNow } },
    });
    if (!fits) {
      if (has('deptSectionId')) throw Object.assign(new Error('That section is not part of the department'), { status: 400 });
      out.deptSectionId = null;
    }
  }
  return out;
}

// GET /api/tickets
router.get('/', requireAuth, async (req, res) => {
  try {
    // Agents see what is assigned to them, what they raised, and the unassigned
    // queue (portal tickets wait there until someone takes them).
    const me = req.session.userId;
    const where = req.session.role === 'ADMIN' ? {} : { OR: [{ assignedToId: me }, { createdById: me }, { assignedToId: null }] };
    const tickets = await req.prisma.ticket.findMany({
      where,
      include: {
        ...PEOPLE,
        _count: { select: { comments: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
    res.json(tickets);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/tickets
router.post('/', requireAuth, async (req, res) => {
  const { title, description, requestor, channel, reportedBy, priority, status, dueDate, assignedToId } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });

  try {
    const links = await linkFields(req.prisma, req.body);
    // No assignee picked: the department's owner in the active rotation plan takes it.
    const auto = assignedToId ? null : await rotationAssignee(req.prisma, { departmentId: links.departmentId, section: req.body.section });
    const body = auto ? { ...req.body, assignedToId: auto.id } : req.body;
    const section = await resolveSection(req.prisma, body);
    const ticket = await req.prisma.ticket.create({
      data: {
        title,
        description: description || null,
        requestor: requestor || null,
        channel: channelOf(channel),
        reportedBy: (reportedBy || '').trim() || null,
        ...links,
        section: section ?? null,
        priority: priority || 'MEDIUM',
        status: status || 'TODO',
        dueDate: dueDate ? new Date(dueDate) : null,
        createdById: req.session.userId,
        assignedToId: auto ? auto.id : assignedToId ? Number(assignedToId) : null,
      },
      include: PEOPLE,
    });

    await req.prisma.activityLog.create({
      data: {
        action: auto ? `Ticket created · ${autoAssignNote(auto)}` : 'Ticket created',
        ticketId: ticket.id,
        performedById: req.session.userId,
      },
    });

    res.status(201).json(ticket);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// GET /api/tickets/:id
router.get('/:id', requireAuth, async (req, res) => {
  try {
    const ticket = await req.prisma.ticket.findUnique({
      where: { id: Number(req.params.id) },
      include: {
        ...PEOPLE,
        comments: {
          include: { author: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
        activityLog: {
          include: { performedBy: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
        check: { select: { id: true, name: true, kind: true } },
        timeEntries: {
          include: { user: { select: { id: true, name: true } } },
          orderBy: { startedAt: 'asc' },
        },
      },
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket not found' });
    res.json({ ...ticket, timer: timerState(ticket.timeEntries) });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/tickets/:id
router.patch('/:id', requireAuth, async (req, res) => {
  const { title, description, requestor, channel, reportedBy, priority, status, resolution, dueDate, assignedToId, dueDateChangeReason } = req.body;
  const ticketId = Number(req.params.id);

  try {
    const existing = await req.prisma.ticket.findUnique({ where: { id: ticketId } });
    if (!existing) return res.status(404).json({ error: 'Ticket not found' });

    // Closing needs a real resolution (cause and fix), same rule as the Finish button.
    // PC Health ticket: closing waits for the PC's next report to verify; reopening clears that.
    let pcVerify = {};
    if (existing.pcId && existing.pcCheck && status && status !== existing.status) {
      pcVerify = status === 'DONE'
        ? { pcVerify: 'PENDING', pcVerifyAt: null, pcVerifyNote: null }
        : existing.status === 'DONE' ? { pcVerify: null, pcVerifyAt: null, pcVerifyNote: null } : {};
    }

    if (status === 'DONE' && existing.status !== 'DONE') {
      const problem = existing.checkId
        ? (resolution && resolution.trim() ? '' : 'Write what you checked and what you found')
        : resolutionProblem(resolution);
      if (problem) return res.status(400).json({ error: problem });
      await req.prisma.timeEntry.updateMany({ where: { ticketId, endedAt: null }, data: { endedAt: new Date() } });
    }

    const links = await linkFields(req.prisma, req.body, existing);
    const section = await resolveSection(req.prisma, req.body, existing);
    // A PC Health ticket with no due date gets one 24 hours after it is first assigned.
    const autoDue = existing.channel === 'PC_HEALTH' && !existing.dueDate && !dueDate
      && !existing.assignedToId && assignedToId ? new Date(Date.now() + 24 * 3600 * 1000) : null;
    const updated = await req.prisma.ticket.update({
      where: { id: ticketId },
      data: {
        ...(title !== undefined && { title }),
        ...(description !== undefined && { description }),
        ...(requestor !== undefined && { requestor }),
        ...(channel !== undefined && { channel: channelOf(channel) }),
        ...(reportedBy !== undefined && { reportedBy: (reportedBy || '').trim() || null }),
        ...links,
        ...(section !== undefined && { section }),
        ...(priority !== undefined && { priority }),
        ...(status !== undefined && { status }),
        ...(resolution !== undefined && { resolution }),
        ...(dueDate !== undefined && { dueDate: dueDate ? new Date(dueDate) : null }),
        ...(autoDue && { dueDate: autoDue }),
        ...(assignedToId !== undefined && { assignedToId: assignedToId ? Number(assignedToId) : null }),
        ...pcVerify,
      },
      include: PEOPLE,
    });

    if ((existing.deptSectionId || null) !== (updated.deptSectionId || null)) {
      const old = existing.deptSectionId ? await req.prisma.section.findUnique({ where: { id: existing.deptSectionId } }) : null;
      await req.prisma.activityLog.create({
        data: { action: `Dept section changed from ${old?.name || 'none'} to ${updated.deptSection?.name || 'none'}`, ticketId, performedById: req.session.userId },
      });
    }
    if ((existing.section || null) !== (updated.section || null)) {
      const lbl = v => SECTION_LABEL[v] || 'none';
      await req.prisma.activityLog.create({
        data: { action: `Section changed from ${lbl(existing.section)} to ${lbl(updated.section)}`, ticketId, performedById: req.session.userId },
      });
    }

    if (existing.priority !== updated.priority) {
      await req.prisma.activityLog.create({
        data: { action: `Priority changed from ${existing.priority} to ${updated.priority}`, ticketId, performedById: req.session.userId },
      });
    }

    // Log status change
    if (status && status !== existing.status) {
      await req.prisma.activityLog.create({
        data: {
          action: `Status changed from ${existing.status} to ${status}`,
          ticketId,
          performedById: req.session.userId,
        },
      });
    }

    // Log reassignment
    const newAssignee = assignedToId !== undefined ? (assignedToId ? Number(assignedToId) : null) : existing.assignedToId;
    if (newAssignee !== existing.assignedToId) {
      const ids = [existing.assignedToId, newAssignee].filter(Boolean);
      const people = await req.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
      const nameOf = id => (id ? people.find(u => u.id === id)?.name || `user ${id}` : 'nobody');
      await req.prisma.activityLog.create({
        data: {
          action: `Reassigned from ${nameOf(existing.assignedToId)} to ${nameOf(newAssignee)}`,
          ticketId,
          performedById: req.session.userId,
        },
      });
    }

    if (autoDue) {
      await req.prisma.activityLog.create({
        data: { action: `Due date set to ${autoDue.toISOString().split('T')[0]} (PC Health: 1 day after assignment)`, ticketId, performedById: req.session.userId },
      });
    }

    // Log due date change
    if (dueDate !== undefined) {
      const existingDate = existing.dueDate ? existing.dueDate.toISOString().split('T')[0] : null;
      const newDate = dueDate || null;
      if (newDate !== existingDate) {
        const from = existingDate || 'none';
        const to = newDate || 'none';
        // First due date on a portal ticket: no reason is asked for, so none is logged.
        const firstPortalDue = existing.channel === 'PORTAL' && !existingDate && newDate;
        await req.prisma.activityLog.create({
          data: {
            action: firstPortalDue
              ? `Due date set to ${to}`
              : `Due date changed from ${from} to ${to}. Reason: ${dueDateChangeReason || 'No reason provided'}`,
            ticketId,
            performedById: req.session.userId,
          },
        });
      }
    }

    res.json(updated);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/tickets/:id — admin only
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    await req.prisma.ticket.delete({ where: { id: Number(req.params.id) } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
