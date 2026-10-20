// Optional integration check. Run from a built project with its Compose services available.
// Restarts/recreates only this project's PostgreSQL container, preserving its named volume.
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
require('dotenv').config({ path: resolve(root, '.env'), quiet: true });

let phase = 'Docker Compose prerequisite';
function compose(args) {
  const result = spawnSync('docker', ['compose', ...args], {
    cwd: root, windowsHide: true, stdio: 'pipe', timeout: 180000,
  });
  if (result.error || result.status !== 0) {
    throw new Error('Docker Compose command failed');
  }
}

async function run() {
  compose(['version']);
  compose(['config', '--quiet']);
  phase = 'build and environment prerequisite';
  const { ConfigService } = require('@nestjs/config');
  const { validateEnvironment } = require('../dist/config/environment');
  const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');
  const { Prisma } = require('../dist/generated/prisma/client');
  const prisma = new PrismaService(new ConfigService(validateEnvironment(process.env)));
  // Identifier is generated internally, never accepted from configuration or user input.
  const schemaName = 'hu002_probe_' + randomUUID().replaceAll('-', '');
  const schema = Prisma.raw('"' + schemaName + '"');
  const table = Prisma.sql`${schema}."persistence_probe"`;
  const marker = randomUUID();
  let schemaCreated = false;
  let tableCreated = false;

  async function verifyMarker() {
    const rows = await prisma.$queryRaw(Prisma.sql`SELECT "marker" FROM ${table}`);
    if (rows.length !== 1 || rows[0].marker !== marker) {
      throw new Error('Persistence marker was not preserved');
    }
  }

  try {
    phase = 'Prisma connection and existing migration';
    await prisma.$queryRaw`SELECT 1 FROM "logs_auditoria" LIMIT 0`;
    phase = 'isolated technical persistence marker';
    await prisma.$executeRaw(Prisma.sql`CREATE SCHEMA ${schema}`);
    schemaCreated = true;
    await prisma.$executeRaw(Prisma.sql`CREATE TABLE ${table} ("marker" TEXT PRIMARY KEY)`);
    tableCreated = true;
    await prisma.$executeRaw(Prisma.sql`INSERT INTO ${table} ("marker") VALUES (${marker})`);
    await verifyMarker();
    await prisma.$disconnect();

    phase = 'PostgreSQL restart';
    compose(['restart', 'postgres']);
    compose(['up', '-d', '--wait', '--wait-timeout', '120', 'postgres']);
    await verifyMarker();
    console.log('PASS: Prisma reads the same committed marker after PostgreSQL restart.');
    await prisma.$disconnect();

    phase = 'PostgreSQL container recreation with the same named volume';
    compose(['up', '-d', '--force-recreate', '--wait', '--wait-timeout', '120', 'postgres']);
    await verifyMarker();
    console.log('PASS: Prisma reads the same marker after container recreation.');
  } finally {
    try {
      if (tableCreated) await prisma.$executeRaw(Prisma.sql`DROP TABLE ${table}`);
      if (schemaCreated) await prisma.$executeRaw(Prisma.sql`DROP SCHEMA ${schema}`);
    } catch {
      console.error('Could not clean the isolated technical schema: ' + schemaName);
      process.exitCode = 1;
    } finally {
      await prisma.$disconnect();
    }
  }
}

run().catch(() => {
  // Never print connection strings, Prisma errors or inherited environment values.
  console.error('HU-002 persistence verification failed at: ' + phase + '.');
  console.error('Check Docker/Compose, npm run build, configuration and prisma:migrate:deploy.');
  process.exitCode = 1;
});
