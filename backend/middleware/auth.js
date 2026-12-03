const STAFF = ['ADMIN', 'AGENT'];

// Staff only (agents and admins). A department portal login gets 403 here, so every
// existing agent route stays closed to it without touching each route.
function requireAuth(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (!STAFF.includes(req.session.role)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.session.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Forbidden: Admin only' });
  }
  next();
}

// Department portal logins only. Re-reads the login on every call so a login that an
// agent disables, or moves to another department, takes effect at once.
async function requirePortal(req, res, next) {
  if (!req.session || !req.session.userId) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (req.session.role !== 'PORTAL') {
    return res.status(403).json({ error: 'Forbidden' });
  }
  try {
    const user = await req.prisma.user.findUnique({
      where: { id: req.session.userId },
      select: { id: true, name: true, disabled: true, role: true, departmentId: true },
    });
    if (!user || user.disabled || user.role !== 'PORTAL' || !user.departmentId) {
      return req.session.destroy(() => res.status(401).json({ error: 'Unauthorized' }));
    }
    req.portalUser = user;
    next();
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
}

module.exports = { requireAuth, requireAdmin, requirePortal, STAFF };
