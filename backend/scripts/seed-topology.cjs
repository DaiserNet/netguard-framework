// Script de Sembrado de Topología Lógica y Activos del Laboratorio (HU-006 / NE-17 y NE-31)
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
    throw new Error('No se encontro el cliente Prisma compilado. Ejecuta npm run build o npx prisma generate.');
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
    console.log('--- Sembrando Topología Lógica Air-Gapped ---');

    // 1. Segmentos de Red
    const segments = [
      { id: 'laboratorio-b', name: 'Laboratorio B - Sondas ESP32', cidr: '192.168.10.0/24', type: 'LAB' },
      { id: 'dmz-servicios', name: 'DMZ - Servicios Auditables', cidr: '192.0.2.0/24', type: 'DMZ' },
      { id: 'gestion-red', name: 'Gestión - Servidores NetGuard', cidr: '198.51.100.0/24', type: 'MANAGEMENT' },
    ];

    for (const seg of segments) {
      await prisma.networkSegment.upsert({
        where: { id: seg.id },
        create: seg,
        update: seg,
      });
      console.log(`✓ Segmento configurado: ${seg.name} (${seg.cidr || 'Sin CIDR'})`);
    }

    // 2. Activos de Red
    const assets = [
      { id: 'srv-web-01', name: 'Servidor Web Nginx/HTTP', type: 'WEB_SERVER', ip: '192.0.2.10', segmentId: 'dmz-servicios' },
      { id: 'srv-dns-01', name: 'Servidor DNS Unbound', type: 'DNS_SERVER', ip: '192.0.2.53', segmentId: 'dmz-servicios' },
      { id: 'srv-ssh-01', name: 'Servidor SSH Bastion', type: 'SSH_SERVER', ip: '192.0.2.22', segmentId: 'dmz-servicios' },
      { id: 'srv-backend-01', name: 'API Core NetGuard & DB', type: 'BACKEND', ip: '198.51.100.10', segmentId: 'gestion-red' },
    ];

    for (const ast of assets) {
      await prisma.networkAsset.upsert({
        where: { id: ast.id },
        create: ast,
        update: ast,
      });
      console.log(`✓ Activo configurado: ${ast.name} [${ast.ip}] en ${ast.segmentId}`);
    }

    // 3. Enlaces Topológicos
    const segRoute1 = await prisma.topologyEdge.findFirst({
      where: { sourceSegmentId: 'laboratorio-b', targetSegmentId: 'dmz-servicios', relation: 'ROUTES_TO' },
    });
    if (!segRoute1) {
      await prisma.topologyEdge.create({
        data: {
          relation: 'ROUTES_TO',
          sourceSegment: { connect: { id: 'laboratorio-b' } },
          targetSegment: { connect: { id: 'dmz-servicios' } },
        },
      });
      console.log('✓ Enlace de enrutamiento: laboratorio-b -> dmz-servicios');
    }

    const segRoute2 = await prisma.topologyEdge.findFirst({
      where: { sourceSegmentId: 'laboratorio-b', targetSegmentId: 'gestion-red', relation: 'ROUTES_TO' },
    });
    if (!segRoute2) {
      await prisma.topologyEdge.create({
        data: {
          relation: 'ROUTES_TO',
          sourceSegment: { connect: { id: 'laboratorio-b' } },
          targetSegment: { connect: { id: 'gestion-red' } },
        },
      });
      console.log('✓ Enlace de enrutamiento: laboratorio-b -> gestion-red');
    }

    // Vincular nodo ESP32 si ya existe
    const espNode = await prisma.esp32Node.findFirst();
    if (espNode) {
      const edgeAudit = await prisma.topologyEdge.findFirst({
        where: { sourceNodeId: espNode.nodeId, targetAssetId: 'srv-web-01', relation: 'AUDITS' },
      });
      if (!edgeAudit) {
        await prisma.topologyEdge.create({
          data: {
            relation: 'AUDITS',
            sourceNode: { connect: { nodeId: espNode.nodeId } },
            targetAsset: { connect: { id: 'srv-web-01' } },
          },
        });
        console.log(`✓ Enlace de auditoría: ${espNode.nodeId} -> srv-web-01`);
      }
    }

    console.log('✅ Topología sembrada exitosamente.');
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((err) => {
  console.error('Error durante el sembrado de topología:', err);
  process.exit(1);
});
