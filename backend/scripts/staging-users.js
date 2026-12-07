// Staging only: (re)creates the test logins after staging/refresh-db.ps1 wipes them.
// Refuses to run unless DATABASE_URL points at the local staging database (port 5433).
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

if (!/localhost:5433\//.test(process.env.DATABASE_URL || '')) {
  console.error('Refusing: DATABASE_URL is not the local staging database (localhost:5433).');
  process.exit(1);
}

const prisma = new PrismaClient();
(async () => {
  const passwordHash = await bcrypt.hash('stagingtest', 12);
  for (const [email, name, role] of [
    ['stg-admin@test.local', 'Staging Admin', 'ADMIN'],
    ['stg-agent@test.local', 'Staging Agent', 'AGENT'],
  ]) {
    await prisma.user.upsert({
      where: { email },
      update: { passwordHash, role, disabled: false },
      create: { email, name, role, passwordHash },
    });
    console.log(`ready: ${email} (${role})`);
  }
  await prisma.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
