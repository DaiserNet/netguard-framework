// Script de Sembrado de Casos de Auditoría Iniciales (NE-32, NE-33)
const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');

const envPath = path.resolve(__dirname, '../.env');
dotenv.config({ path: envPath });

function resolvePrismaClient() {
  const candidatePaths = [
    path.resolve(__dirname, '../dist/src/generated/prisma/client.js'),
    path.resolve(__dirname, '../dist/generated/prisma/client.js'),
    path.resolve(__dirname, '../src/generated/prisma/client.js'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      return require(candidate).PrismaClient;
    }
  }

  try {
    return require('@prisma/client').PrismaClient;
  } catch {
    throw new Error('No se encontro el cliente Prisma compilado. Ejecuta npm run build previamente.');
  }
}

async function seed() {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const PrismaClient = resolvePrismaClient();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL no se encuentra definida en el entorno');
  }

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    console.log('--- Sembrando Casos de Auditoría Iniciales ---');

    // 1. Asegurar la existencia de las sondas de prueba
    const now = new Date();
    const testProbe = await prisma.esp32Node.upsert({
      where: { nodeId: 'esp32-lab-01' },
      create: {
        nodeId: 'esp32-lab-01',
        firmwareVersion: '1.2.0',
        ip: '192.168.10.15',
        logicalSegment: 'laboratorio-b',
        status: 'ACTIVE',
        lastActivityAt: now,
      },
      update: {
        status: 'ACTIVE',
        lastActivityAt: now,
      },
    });
    console.log(`✓ Sonda de auditoría lista: ${testProbe.nodeId} (${testProbe.status})`);

    const mTestNodeId = process.env.MQTT_TEST_NODE_ID || 'esp32-test-001';
    const testMqttProbe = await prisma.esp32Node.upsert({
      where: { nodeId: mTestNodeId },
      create: {
        nodeId: mTestNodeId,
        firmwareVersion: '1.2.0',
        ip: '192.168.10.16',
        logicalSegment: 'laboratorio-b',
        status: 'ACTIVE',
        lastActivityAt: now,
      },
      update: {
        status: 'ACTIVE',
        lastActivityAt: now,
      },
    });
    console.log(`✓ Sonda de prueba MQTT lista: ${testMqttProbe.nodeId} (${testMqttProbe.status})`);

    // 2. Casos de prueba iniciales basados en el catálogo
    const cases = [
      {
        id: 'a0000001-0000-0000-0000-000000000001',
        auditId: 'AUDIT-CAMP-2026-01',
        sourceNodeId: testProbe.nodeId,
        targetId: 'srv-web-01',
        protocol: 'TCP',
        port: 80,
        vector: 'CONNECTIVITY',
        expectedResult: 'ALLOWED',
      },
      {
        id: 'a0000001-0000-0000-0000-000000000002',
        auditId: 'AUDIT-CAMP-2026-01',
        sourceNodeId: testProbe.nodeId,
        targetId: 'srv-ssh-01',
        protocol: 'TCP',
        port: 22,
        vector: 'CONNECTIVITY',
        expectedResult: 'ALLOWED',
      },
      {
        id: 'a0000001-0000-0000-0000-000000000003',
        auditId: 'AUDIT-CAMP-2026-01',
        sourceNodeId: testProbe.nodeId,
        targetId: 'srv-web-01',
        protocol: 'TLS',
        port: 443,
        vector: 'TLS_AUDIT',
        expectedResult: 'ALLOWED',
      },
      {
        id: 'a0000001-0000-0000-0000-000000000004',
        auditId: 'AUDIT-CAMP-2026-01',
        sourceNodeId: testProbe.nodeId,
        targetId: 'srv-dns-01',
        protocol: 'TCP',
        port: null,
        vector: 'RECONNAISSANCE',
        expectedResult: 'ALLOWED',
      },
    ];

    for (const c of cases) {
      await prisma.testCase.upsert({
        where: { id: c.id },
        create: c,
        update: c,
      });
      console.log(`✓ Caso de auditoría sembrado: ${c.id} [${c.vector} -> ${c.targetId}:${c.port ?? 'all'}]`);
    }

    console.log('✅ Casos de auditoría sembrados exitosamente.');
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((err) => {
  console.error('Error durante el sembrado de casos de auditoría:', err);
  process.exit(1);
});
