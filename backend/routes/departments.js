const express = require('express');
const bcrypt = require('bcryptjs');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();

const clean = v => (typeof v === 'string' ? v.trim() : '') || null;
const fail = (status, message) => Object.assign(new Error(message), { status });
const send = (res, err) => {
  if (err.status) return res.status(err.status).json({ error: err.message });
  if (err.code === 'P2002') return res.status(409).json({ error: 'That name or username is already in use' });
  console.error(err);
  res.status(500).json({ error: 'Server error' });
};

// GET /api/departments  (all departments, with their sections, portal login and contact count)
// sections: the ones this department uses, in name order. Hidden sections are included with active false.
router.get('/', requireAuth, async (req, res) => {
  try {
    const departments = await req.prisma.department.findMany({
      orderBy: { name: 'asc' },
      include: {
        sections: { include: { section: { select: { id: true, name: true, active: true } } } },
        logins: { where: { role: 'PORTAL' }, select: { id: true, email: true, name: true, ownerMobile: true, disabled: true, createdAt: true } },
        _count: { select: { contacts: { where: { active: true } }, tickets: true } },
      },
    });
    res.json(departments.map(d => ({
      ...d,
      sections: d.sections.map(x => x.section).sort((a, b) => a.name.localeCompare(b.name)),
    })));
  } catch (err) { send(res, err); }
});

// POST /api/departments  { name }
router.post('/', requireAuth, async (req, res) => {
  const name = clean(req.body.name);
  if (!name) return res.status(400).json({ error: 'Department name is required' });
  try {
    res.status(201).json(await req.prisma.department.create({ data: { name } }));
  } catch (err) { send(res, err); }
});

// ---- Section master ----

// GET /api/departments/sections  (every section, with the departments that use it and its ticket count)
router.get('/sections', requireAuth, async (req, res) => {
  try {
    const sections = await req.prisma.section.findMany({
      orderBy: { name: 'asc' },
      include: { departments: { select: { departmentId: true } }, _count: { select: { tickets: true } } },
    });
    res.json(sections.map(s => ({ ...s, departmentIds: s.departments.map(x => x.departmentId), departments: undefined })));
  } catch (err) { send(res, err); }
});

// POST /api/departments/sections  { name }
router.post('/sections', requireAuth, async (req, res) => {
  const name = clean(req.body.name);
  if (!name) return res.status(400).json({ error: 'Section name is required' });
  try {
    res.status(201).json(await req.prisma.section.create({ data: { name } }));
  } catch (err) { send(res, err); }
});

// PATCH /api/departments/sections/:id  { name?, active?, departmentIds? }
// departmentIds replaces the list of departments that use this section.
router.patch('/sections/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const data = {};
  if (req.body.name !== undefined) {
    data.name = clean(req.body.name);
    if (!data.name) return res.status(400).json({ error: 'Section name is required' });
  }
  if (req.body.active !== undefined) data.active = !!req.body.active;
  try {
    const section = await req.prisma.$transaction(async tx => {
      const s = await tx.section.update({ where: { id }, data });
      if (Array.isArray(req.body.departmentIds)) {
        const ids = [...new Set(req.body.departmentIds.map(Number).filter(Boolean))];
        await tx.departmentSection.deleteMany({ where: { sectionId: id, departmentId: { notIn: ids } } });
        await tx.departmentSection.createMany({ data: ids.map(departmentId => ({ departmentId, sectionId: id })), skipDuplicates: true });
      }
      return s;
    });
    res.json(section);
  } catch (err) { send(res, err); }
});

// PATCH /api/departments/:id  { name?, active? }
router.patch('/:id', requireAuth, async (req, res) => {
  const data = {};
  if (req.body.name !== undefined) {
    data.name = clean(req.body.name);
    if (!data.name) return res.status(400).json({ error: 'Department name is required' });
  }
  if (req.body.active !== undefined) data.active = !!req.body.active;
  try {
    res.json(await req.prisma.department.update({ where: { id: Number(req.params.id) }, data }));
  } catch (err) { send(res, err); }
});

// ---- Contacts (agents can view and add; the department manages them in the portal) ----

// GET /api/departments/:id/contacts
router.get('/:id/contacts', requireAuth, async (req, res) => {
  try {
    const contacts = await req.prisma.contact.findMany({
      where: { departmentId: Number(req.params.id), ...(req.query.all ? {} : { active: true }) },
      orderBy: { name: 'asc' },
    });
    res.json(contacts);
  } catch (err) { send(res, err); }
});

// POST /api/departments/:id/contacts  { name, role, mobile, email }
router.post('/:id/contacts', requireAuth, async (req, res) => {
  const name = clean(req.body.name);
  const mobile = clean(req.body.mobile);
  if (!name || !mobile) return res.status(400).json({ error: 'Name and mobile are required' });
  try {
    const contact = await req.prisma.contact.create({
      data: { name, mobile, role: clean(req.body.role), email: clean(req.body.email), departmentId: Number(req.params.id) },
    });
    res.status(201).json(contact);
  } catch (err) { send(res, err); }
});

// ---- End users: one shared portal login per department ----

// POST /api/departments/:id/login  { username, password, ownerName, ownerMobile, ownerRole, ownerEmail }
router.post('/:id/login', requireAuth, async (req, res) => {
  const departmentId = Number(req.params.id);
  const username = clean(req.body.username)?.toLowerCase();
  const ownerName = clean(req.body.ownerName);
  const ownerMobile = clean(req.body.ownerMobile);
  const password = req.body.password || '';
  if (!username || !ownerName || !ownerMobile) {
    return res.status(400).json({ error: 'Username, owner name and owner mobile are required' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });

  try {
    const login = await req.prisma.$transaction(async tx => {
      const dept = await tx.department.findUnique({ where: { id: departmentId }, include: { logins: { where: { role: 'PORTAL' } } } });
      if (!dept) throw fail(404, 'Department not found');
      if (dept.logins.length) throw fail(409, `${dept.name} already has a portal login`);

      const user = await tx.user.create({
        data: {
          email: username,
          name: ownerName,
          ownerMobile,
          role: 'PORTAL',
          departmentId,
          passwordHash: await bcrypt.hash(password, 12),
        },
        select: { id: true, email: true, name: true, ownerMobile: true, disabled: true, createdAt: true },
      });

      // The owner is the department's first contact, unless someone with that mobile is already there.
      const already = await tx.contact.findFirst({ where: { departmentId, mobile: ownerMobile, active: true } });
      if (!already) {
        await tx.contact.create({
          data: { name: ownerName, mobile: ownerMobile, role: clean(req.body.ownerRole), email: clean(req.body.ownerEmail), departmentId },
        });
      }
      return user;
    });
    res.status(201).json(login);
  } catch (err) { send(res, err); }
});

// PATCH /api/departments/login/:userId  { disabled?, password?, ownerName?, ownerMobile? }
router.patch('/login/:userId', requireAuth, async (req, res) => {
  const id = Number(req.params.userId);
  try {
    const user = await req.prisma.user.findUnique({ where: { id } });
    if (!user || user.role !== 'PORTAL') return res.status(404).json({ error: 'Portal login not found' });

    const data = {};
    if (req.body.disabled !== undefined) data.disabled = !!req.body.disabled;
    if (req.body.ownerName !== undefined) data.name = clean(req.body.ownerName) || user.name;
    if (req.body.ownerMobile !== undefined) data.ownerMobile = clean(req.body.ownerMobile);
    if (req.body.password !== undefined) {
      if ((req.body.password || '').length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
      data.passwordHash = await bcrypt.hash(req.body.password, 12);
    }
    const updated = await req.prisma.user.update({
      where: { id }, data,
      select: { id: true, email: true, name: true, ownerMobile: true, disabled: true, createdAt: true },
    });
    // A disabled login is refused on its next request by requirePortal, which re-reads it.
    res.json(updated);
  } catch (err) { send(res, err); }
});

module.exports = router;
