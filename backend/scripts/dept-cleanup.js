// One-off: brings the Department list in line with the agreed main departments and sections (2026-12-07).
// Works by name, so it runs the same on staging and live. Safe to run twice.
//   node scripts/dept-cleanup.js           dry run: prints what it would do, changes nothing
//   node scripts/dept-cleanup.js --apply   does it
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const STORE = ['Café', 'Nutrition', 'Home Delivery', 'Discount Store', 'Pizza', 'F&V'];
// [code, main department, its sections]
const MAINS = [
  ['M01', 'Administration', ['Reception']],
  ['M02', 'Al Barsha', STORE],
  ['M03', 'City Land', STORE],
  ['M04', 'Finance', ['Inventory', 'Accounts']],
  ['M05', 'Golden Mile', STORE],
  ['M06', 'Greens', STORE],
  ['M07', 'HR', ['Payroll']],
  ['M08', 'Information Technology', ['Infra', 'Ecommerce', 'ERP', 'Retail']],
  ['M09', 'Marketing', ['Digital', 'Customer Service']],
  ['M10', 'Mirdif', STORE],
  ['M11', 'Nation Tower', STORE],
  ['M12', 'Operations', ['HSE', 'Hygiene', 'Maintenance', 'Transport']],
  ['M13', 'Production', ['Bakery', 'Butchery']],
  ['M14', 'Purchase', ['Purchase', 'Logistics']],
  ['M15', 'Rapid', ['FSD']],
  ['M16', 'Retail', ['F&V', 'Product Manager']],
  ['M17', 'SZR', STORE],
  ['M18', 'Warehouse', ['OFC', 'GSL']],
];
// Old department name -> [main department, section or null]. Its tickets take the section.
const MOVES = {
  'Barsha': ['Al Barsha', null],
  'Goldenmile': ['Golden Mile', null],
  'Nation-Tower': ['Nation Tower', null],
  'Accounts': ['Finance', null],
  'Purchasing Dept': ['Purchase', null],
  'Rapid Accounts': ['Rapid', null],
  'OFC Warehouse': ['Warehouse', null],
  '700 - Warehouse': ['Warehouse', null],   // OFC or GSL not known, section left blank
  '780- Warehouse': ['Warehouse', null],
  'Customer Service': ['Marketing', 'Customer Service'],
  'Ecommerce': ['Information Technology', 'Ecommerce'],
  'Maintenance': ['Operations', 'Maintenance'],
  'Transport': ['Operations', 'Transport'],
  'NDB-BAKERY': ['Production', 'Bakery'],
  'NRB-BUTCHERY': ['Production', 'Butchery'],
  'Product Fulfillment Manager': ['Retail', 'Product Manager'],
};

async function run(tx) {
  const log = (...a) => console.log(...a);
  const all = await tx.department.findMany({ include: { logins: { where: { role: 'PORTAL' }, select: { id: true } } } });
  const byName = new Map(all.map(d => [d.name, d]));

  // 1. Section master and links (links are only added, never removed, so admin edits survive a re-run)
  const secId = {};
  for (const name of [...new Set(MAINS.flatMap(m => m[2]))]) {
    const s = await tx.section.upsert({ where: { name }, update: {}, create: { name } });
    secId[name] = s.id;
  }

  // 2. Main departments: rename an old name in place where the main does not exist yet
  for (const [from, [to, sec]] of Object.entries(MOVES)) {
    if (!sec && byName.has(from) && !byName.has(to)) {
      const src = byName.get(from);
      await tx.department.update({ where: { id: src.id }, data: { name: to } });
      byName.delete(from); byName.set(to, { ...src, name: to });
      log(`rename  "${from}" -> "${to}"`);
    }
  }
  await tx.department.updateMany({ where: { code: { not: null } }, data: { code: null } });
  for (const [code, name, sections] of MAINS) {
    let d = byName.get(name);
    if (d) await tx.department.update({ where: { id: d.id }, data: { code, active: true } });
    else {
      d = { ...(await tx.department.create({ data: { name, code } })), logins: [] };
      byName.set(name, d);
      log(`create  "${name}"`);
    }
    await tx.departmentSection.createMany({
      data: sections.map(s => ({ departmentId: d.id, sectionId: secId[s] })), skipDuplicates: true,
    });
  }

  // 3. Merge the old departments into their main, tickets taking the section
  for (const [from, [to, sec]] of Object.entries(MOVES)) {
    const src = byName.get(from), dst = byName.get(to);
    if (!src) continue;
    if (src.logins.length && dst.logins.length) throw new Error(`"${from}" and "${to}" both have a portal login; sort that out by hand first`);
    const where = { departmentId: src.id }, data = { departmentId: dst.id };
    let tagged = 0;
    if (sec) tagged = (await tx.ticket.updateMany({ where: { ...where, deptSectionId: null }, data: { deptSectionId: secId[sec] } })).count;
    const t = await tx.ticket.updateMany({ where, data });
    const c = await tx.contact.updateMany({ where, data });
    const u = await tx.user.updateMany({ where, data });
    const p = await tx.pc.updateMany({ where, data });
    await tx.department.delete({ where: { id: src.id } });
    if (src.logins.length) dst.logins = src.logins;
    byName.delete(from);
    log(`merge   "${from}" -> "${to}${sec ? ' / ' + sec : ''}"  (${t.count} tickets${sec ? `, ${tagged} given the section` : ''}, ${c.count} contacts, ${u.count} logins, ${p.count} PCs)`);
  }

  // 4. Anything left that is not on the list
  const known = new Set(MAINS.map(m => m[1]));
  const left = [...byName.keys()].filter(n => !known.has(n));
  if (left.length) log(`NOT ON THE LIST (left as is): ${left.join(', ')}`);

  const final = await tx.department.findMany({
    orderBy: { name: 'asc' },
    include: { sections: { include: { section: true } }, _count: { select: { tickets: true } } },
  });
  log('\nResult:');
  final.forEach(d => log(`  ${(d.code || '').padEnd(4)} ${d.name.padEnd(24)} ${String(d._count.tickets).padStart(3)} tickets${d.active ? '' : '  (hidden)'}  [${d.sections.map(x => x.section.name).join(', ')}]`));
}

(async () => {
  try {
    await prisma.$transaction(async tx => {
      await run(tx);
      if (!APPLY) throw Object.assign(new Error('dry run'), { dry: true });
    }, { timeout: 60000 });
    console.log('\nApplied.');
  } catch (err) {
    if (err.dry) console.log('\nDry run only, nothing changed. Run again with --apply.');
    else { console.error(err.message); process.exitCode = 1; }
  } finally {
    await prisma.$disconnect();
  }
})();
