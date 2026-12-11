const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();

// Body fields must be non-empty strings. Anything else (arrays, objects, numbers)
// is a 400, not a database error and a 500.
const isText = (v) => typeof v === 'string' && v.length > 0;

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!isText(email) || !isText(password)) {
    return res.status(400).json({ error: 'Email and password required' });
  }

  try {
    const user = await req.prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (user.disabled) {
      return res.status(403).json({ error: 'Account is disabled. Contact your administrator.' });
    }

    if (user.role === 'PORTAL' && !user.departmentId) {
      return res.status(403).json({ error: 'This login is not linked to a department. Contact IT.' });
    }

    req.session.userId = user.id;
    req.session.role = user.role;

    const department = user.departmentId
      ? await req.prisma.department.findUnique({ where: { id: user.departmentId }, select: { id: true, name: true } })
      : null;

    res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      department,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

// GET /api/auth/me
router.get('/me', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }

  try {
    const user = await req.prisma.user.findUnique({
      where: { id: req.session.userId },
      select: { id: true, name: true, email: true, role: true, disabled: true, department: { select: { id: true, name: true } } },
    });
    if (!user) return res.status(401).json({ error: 'User not found' });
    if (user.disabled && user.role === 'PORTAL') {
      return req.session.destroy(() => res.status(401).json({ error: 'Not authenticated' }));
    }
    delete user.disabled;
    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

// PATCH /api/auth/password — change own password (any authenticated user)
router.patch('/password', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'Unauthorized' });
  // A department login is shared; only IT resets it, so nobody locks the others out.
  if (req.session.role === 'PORTAL') return res.status(403).json({ error: 'Ask IT to change this password' });
  const { currentPassword, newPassword } = req.body || {};
  if (!isText(currentPassword) || !isText(newPassword)) {
    return res.status(400).json({ error: 'Current and new password are required' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'New password must be at least 6 characters' });
  }
  try {
    const user = await req.prisma.user.findUnique({ where: { id: req.session.userId } });
    const valid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await req.prisma.user.update({ where: { id: req.session.userId }, data: { passwordHash } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
});

module.exports = router;
