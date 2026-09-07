const { resolve } = require('node:path');
const { existsSync } = require('node:fs');
const { randomBytes, scryptSync, timingSafeEqual } = require('node:crypto');

const root = resolve(__dirname, '..');
require('dotenv').config({ path: resolve(root, '.env'), quiet: true });

function getPrismaClient() {
  const clientPath = resolve(root, 'dist', 'generated', 'prisma', 'client.js');
  if (!existsSync(clientPath)) {
    console.log('Prerequisites missing. Running build to prepare Prisma client...');
    const { spawnSync } = require('node:child_process');
    const result = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true });
    if (result.status !== 0) {
      throw new Error('Build failed; cannot instantiate Prisma client.');
    }
  }

  const { PrismaClient } = require('../dist/generated/prisma/client.js');
  const { PrismaPg } = require('@prisma/adapter-pg');

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || !databaseUrl.trim()) {
    throw new Error('DATABASE_URL is required in environment or .env file');
  }

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  return new PrismaClient({ adapter });
}

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64);
  const hash = `scrypt$${salt}$${derivedKey.toString('hex')}`;

  // Self-verification
  const testDerived = scryptSync(password, salt, 64);
  if (!timingSafeEqual(derivedKey, testDerived)) {
    throw new Error('Internal error: Hash verification self-test failed');
  }

  return hash;
}

async function main() {
  const username = (process.env.OPERATOR_USERNAME || 'auditor').trim();
  const password = process.env.OPERATOR_PASSWORD || 'AuditorPass123!';

  if (!username) {
    throw new Error('OPERATOR_USERNAME cannot be empty');
  }

  console.log(`[seed-operator] Seeding operator user '${username}'...`);
  const prisma = getPrismaClient();

  try {
    const passwordHash = hashPassword(password);
    const user = await prisma.user.upsert({
      where: { username },
      update: {
        passwordHash,
        isActive: true,
      },
      create: {
        username,
        passwordHash,
        isActive: true,
      },
    });

    console.log(`[seed-operator] Successfully seeded operator user:`);
    console.log(`  ID:       ${user.id}`);
    console.log(`  Username: ${user.username}`);
    console.log(`  Active:   ${user.isActive}`);
    console.log(`  Updated:  ${user.updatedAt.toISOString()}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('[seed-operator] Error:', err.message);
  process.exit(1);
});
