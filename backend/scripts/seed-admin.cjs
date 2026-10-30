const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');
const bcrypt = require('bcrypt');

const envPath = path.resolve(__dirname, '../.env');
dotenv.config({ path: envPath });

function resolvePrismaClient() {
  const candidatePaths = [
    path.resolve(__dirname, '../dist/src/generated/prisma/client.js'),
    path.resolve(__dirname, '../dist/generated/prisma/client.js'),
  ];

  for (const candidate of candidatePaths) {
    if (fs.existsSync(candidate)) {
      return require(candidate).PrismaClient;
    }
  }

  try {
    return require('@prisma/client').PrismaClient;
  } catch {
    throw new Error('No se encontro el cliente Prisma compilado en dist/. Ejecuta npm run build previamente.');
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
    const existingCount = await prisma.user.count();
    if (existingCount > 0) {
      console.log('Sembrado omitido: La base de datos ya contiene operadores registrados.');
      return;
    }

    const username = process.env.OPERATOR_USERNAME || 'admin';
    const password = process.env.OPERATOR_PASSWORD || 'AdminNetGuard2026!';

    // Rondas de salt para hashing criptografico con bcrypt
    const passwordHash = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: {
        username,
        passwordHash,
        isActive: true,
      },
    });

    console.log(`Operador administrador sembrado exitosamente: ${user.username}`);
  } finally {
    await prisma.$disconnect();
  }
}

seed().catch((err) => {
  console.error('Error durante el sembrado del operador administrador:', err);
  process.exit(1);
});
