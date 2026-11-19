// ------------------------------------------------------------------------------
// Script de Verificación de Persistencia de PostgreSQL (HU-002 / NE-15)
// Valida que los datos escritos sobrevivan a reinicios del contenedor Docker
// ------------------------------------------------------------------------------
const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
require('dotenv').config({ path: resolve(root, '.env'), quiet: true });

function compose(args) {
  const result = spawnSync('docker', ['compose', ...args], {
    cwd: root, windowsHide: true, stdio: 'pipe', timeout: 180000,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Comando Docker Compose fallido: docker compose ${args.join(' ')}`);
  }
}

async function run() {
  console.log('1. Validando configuración de Docker Compose...');
  compose(['version']);
  compose(['config', '--quiet']);

  const { ConfigService } = require('@nestjs/config');
  const { validateEnvironment } = require('../dist/config/environment');
  const { PrismaService } = require('../dist/shared/infrastructure/persistence/prisma.service');
  const { Prisma } = require('../dist/generated/prisma/client');
  const prisma = new PrismaService(new ConfigService(validateEnvironment(process.env)));

  const schemaName = 'probe_' + randomUUID().replaceAll('-', '');
  const schema = Prisma.raw('"' + schemaName + '"');
  const table = Prisma.sql`${schema}."persistence_marker"`;
  const marker = randomUUID();

  async function verifyMarker() {
    const rows = await prisma.$queryRaw(Prisma.sql`SELECT "marker" FROM ${table}`);
    if (rows.length !== 1 || rows[0].marker !== marker) {
      throw new Error('El marcador de persistencia no coincide o fue destruido.');
    }
  }

  try {
    console.log('2. Conectando con PostgreSQL mediante Prisma...');
    await prisma.$queryRaw`SELECT 1`;

    console.log('3. Creando tabla de prueba y registrando marcador único...');
    await prisma.$executeRaw(Prisma.sql`CREATE SCHEMA ${schema}`);
    await prisma.$executeRaw(Prisma.sql`CREATE TABLE ${table} ("marker" TEXT PRIMARY KEY)`);
    await prisma.$executeRaw(Prisma.sql`INSERT INTO ${table} ("marker") VALUES (${marker})`);

    await verifyMarker();
    await prisma.$disconnect();

    console.log('4. Reiniciando el contenedor de PostgreSQL para simular fallo...');
    compose(['restart', 'postgres']);
    compose(['up', '-d', '--wait', '--wait-timeout', '120', 'postgres']);

    console.log('5. Verificando que los datos sobreviven en el volumen persistente...');
    await verifyMarker();
    console.log('✅ ÉXITO: PostgreSQL preservó los datos íntegros tras el reinicio del contenedor.');
  } finally {
    try {
      await prisma.$executeRaw(Prisma.sql`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await prisma.$disconnect();
    } catch {
      // Limpieza silenciosa
    }
  }
}

run().catch((err) => {
  console.error('❌ FALLO en la prueba de persistencia:', err.message);
  process.exit(1);
});
