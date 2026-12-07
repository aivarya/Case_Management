// IT sections. Each IT team member has a home section. Assigning a ticket to them fills
// it in; for members marked sectionFixed it is always their section and cannot be changed.
// PC Health tickets are the exception: they start in ENDPOINT, ignore the fixed-section rule,
// keep their section when reassigned, and the agent may change it.
const SECTIONS = ['ERP', 'ECOM', 'INFRA', 'RETAIL', 'ENDPOINT'];
const SECTION_LABEL = { ERP: 'ERP', ECOM: 'E-Com', INFRA: 'Infra', RETAIL: 'Retail', ENDPOINT: 'Endpoint Support' };
const PC_HEALTH_SECTION = 'ENDPOINT';
const sectionOf = s => (SECTIONS.includes(s) ? s : null);

async function homeSection(prisma, userId) {
  if (!userId) return null;
  return prisma.user.findUnique({ where: { id: Number(userId) }, select: { section: true, sectionFixed: true } });
}

// The section a ticket should have after this change, or undefined to leave it as it is.
// body.section is what the form sent (if anything); existing is the ticket before the change.
async function resolveSection(prisma, body, existing = {}) {
  const has = k => Object.prototype.hasOwnProperty.call(body, k);
  if (existing.pcId) {
    if (!has('section')) return existing.section ? undefined : PC_HEALTH_SECTION;
    return sectionOf(body.section) || PC_HEALTH_SECTION;
  }
  const assigneeId = has('assignedToId') ? (body.assignedToId ? Number(body.assignedToId) : null) : existing.assignedToId;
  const home = await homeSection(prisma, assigneeId);
  if (home?.sectionFixed && home.section) return home.section;
  if (has('section')) return sectionOf(body.section);
  const assigneeChanged = has('assignedToId') && assigneeId !== (existing.assignedToId ?? null);
  if (assigneeChanged && home?.section) return home.section;
  if (!existing.section && home?.section) return home.section;
  return undefined;
}

module.exports = { SECTIONS, SECTION_LABEL, PC_HEALTH_SECTION, sectionOf, resolveSection };
