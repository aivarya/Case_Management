const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const prisma = new PrismaClient();

// Runs on every backend start. It only creates a first admin on an empty
// database, so a removed default admin is never brought back.
async function main() {
  const admins = await prisma.user.count({ where: { role: 'ADMIN' } });
  if (admins > 0) {
    console.log('Seed skipped: an admin already exists');
    return;
  }

  const passwordHash = await bcrypt.hash('admin123', 12);
  const admin = await prisma.user.create({
    data: {
      name: 'Admin User',
      email: 'admin@company.com',
      passwordHash,
      role: 'ADMIN',
    },
  });

  console.log('Seed complete');
  console.log(`   Admin user: ${admin.email} / password: admin123`);
  console.log('   Change the password after first login!');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
