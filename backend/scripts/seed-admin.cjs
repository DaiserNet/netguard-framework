const path = require('node:path');
const fs = require('node:fs');
const dotenv = require('dotenv');
const bcrypt = require('bcrypt');

const envPath = path.resolve(__dirname, '../.env');
dotenv.config({ path: envPath });

class SeedConfigurationError extends Error {}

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
    throw new SeedConfigurationError('No se encontro el cliente Prisma compilado en dist/. Ejecuta npm run build previamente.');
  }
}

async function seed() {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const PrismaClient = resolvePrismaClient();

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new SeedConfigurationError('DATABASE_URL no se encuentra definida en el entorno');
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
    const password = process.env.OPERATOR_PASSWORD;

    if (!password?.trim() || Array.from(password).length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      throw new SeedConfigurationError(
        'OPERATOR_PASSWORD debe contener al menos 8 caracteres y como máximo 72 bytes UTF-8.',
      );
    }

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
  const message = err instanceof SeedConfigurationError
    ? err.message
    : 'Revisa las dependencias, la conexión a PostgreSQL y las migraciones.';
  console.error('Error durante el sembrado del operador inicial.', message);
  process.exitCode = 1;
});
