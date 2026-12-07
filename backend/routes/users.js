const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const router = express.Router();

// GET /api/users — all authenticated users (agents need this for assignment dropdown)
router.get('/', requireAuth, async (req, res) => {
  try {
    // Agents get a minimal list for assignment; admins get full details
    const isAdmin = req.session.role === 'ADMIN';
    const select = isAdmin
      ? { id: true, name: true, email: true, role: true, disabled: true, createdAt: true, section: true, sectionFixed: true }
      : { id: true, name: true, email: true, section: true, sectionFixed: true };
    const users = await req.prisma.user.findMany({
      // Department portal logins live on the End users page, never in assignee lists.
      where: isAdmin ? { role: { not: 'PORTAL' } } : { disabled: false, role: { not: 'PORTAL' } },
      select,
      orderBy: { name: 'asc' },
    });
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/users/:id/disable — toggle disabled status (admin only)
router.patch('/:id/disable', requireAdmin, async (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.session.userId) {
    return res.status(400).json({ error: 'You cannot disable your own account' });
  }
  try {
    const user = await req.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const updated = await req.prisma.user.update({
      where: { id: userId },
      data: { disabled: !user.disabled },
      select: { id: true, name: true, email: true, role: true, disabled: true },
    });
    res.json(updated);
  } catch (err) {
    console.error('Disable user error:', err.message);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// Sign a user out everywhere. The role is held in the session, so after a role change or a
// password reset the old session must go, or it keeps the old rights until it expires.
function endSessions(req, userId) {
  const store = req.sessionStore;
  if (!store || typeof store.all !== 'function') return Promise.resolve();
  return new Promise(resolve => {
    store.all((err, sessions) => {
      if (err || !sessions) return resolve();
      const list = Array.isArray(sessions) ? sessions.map(s => [s.id, s]) : Object.entries(sessions);
      const ids = list.filter(([, s]) => s && s.userId === userId).map(([id]) => id);
      let left = ids.length;
      if (!left) return resolve();
      ids.forEach(id => store.destroy(id, () => { if (--left === 0) resolve(); }));
    });
  });
}

// PATCH /api/users/:id — admin edits name, email, role; optional new password
router.patch('/:id', requireAdmin, async (req, res) => {
  const userId = Number(req.params.id);
  const { name, email, role, password } = req.body;
  try {
    const user = await req.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role === 'PORTAL') return res.status(404).json({ error: 'User not found' });

    const data = {};
    if (name !== undefined) {
      if (!String(name).trim()) return res.status(400).json({ error: 'Name is required' });
      data.name = String(name).trim();
    }
    if (email !== undefined) {
      const e = String(email).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return res.status(400).json({ error: 'Enter a valid email' });
      if (e !== user.email.toLowerCase()) {
        const taken = await req.prisma.user.findFirst({ where: { email: { equals: e, mode: 'insensitive' }, NOT: { id: userId } } });
        if (taken) return res.status(409).json({ error: 'Email already in use' });
      }
      data.email = e;
    }
    if (role !== undefined && role !== user.role) {
      if (!['ADMIN', 'AGENT'].includes(role)) return res.status(400).json({ error: 'Role must be Admin or Agent' });
      if (userId === req.session.userId) return res.status(400).json({ error: 'You cannot change your own role' });
      data.role = role;
    }
    if (password) {
      if (String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
      data.passwordHash = await bcrypt.hash(String(password), 12);
    }
    if (!Object.keys(data).length) return res.status(400).json({ error: 'Nothing to change' });

    const updated = await req.prisma.user.update({
      where: { id: userId },
      data,
      select: { id: true, name: true, email: true, role: true, disabled: true, createdAt: true },
    });
    // Another user's role or password changed: sign them out so it applies at once.
    if ((data.role || data.passwordHash) && userId !== req.session.userId) await endSessions(req, userId);
    res.json(updated);
  } catch (err) {
    console.error('Edit user error:', err.message);
    res.status(500).json({ error: 'Server error' });
  }
});

// DELETE /api/users/:id — admin only
router.delete('/:id', requireAdmin, async (req, res) => {
  const userId = Number(req.params.id);
  if (userId === req.session.userId) {
    return res.status(400).json({ error: 'You cannot delete your own account' });
  }
  try {
    // Unassign tickets assigned to this user
    await req.prisma.ticket.updateMany({
      where: { assignedToId: userId },
      data: { assignedToId: null },
    });
    // Reassign created tickets to admin (session user)
    await req.prisma.ticket.updateMany({
      where: { createdById: userId },
      data: { createdById: req.session.userId },
    });
    // Delete comments by this user
    await req.prisma.comment.deleteMany({ where: { authorId: userId } });
    // Delete activity logs by this user
    await req.prisma.activityLog.deleteMany({ where: { performedById: userId } });
    // Now delete the user
    await req.prisma.user.delete({ where: { id: userId } });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete user error:', err.message);
    res.status(500).json({ error: err.message || 'Server error' });
  }
});

// POST /api/users — admin only
router.post('/', requireAdmin, async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email, and password are required' });
  }

  try {
    const existing = await req.prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(409).json({ error: 'Email already in use' });

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await req.prisma.user.create({
      data: {
        name,
        email,
        passwordHash,
        role: role === 'ADMIN' ? 'ADMIN' : 'AGENT',
      },
      select: { id: true, name: true, email: true, role: true },
    });

    res.status(201).json(user);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
