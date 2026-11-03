'use strict';

// Ejecutar por stdin dentro del contenedor backend del smoke.
require('reflect-metadata');

const assert = require('node:assert/strict');
const { randomBytes, scryptSync } = require('node:crypto');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('/app/dist/generated/prisma/client.js');

const base = 'http://frontend:8080/api/v1';

async function request(path, expectedStatus, options = {}) {
  const response = await fetch(base + path, {
    ...options,
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });

  assert(
    response.status === expectedStatus,
    `${path}: HTTP ${response.status}; esperado ${expectedStatus}`,
  );
  assert(
    /application\/json/i.test(response.headers.get('content-type') ?? ''),
    `${path}: respuesta distinta de JSON`,
  );

  return response.json();
}

function loginBody(username, password) {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  };
}

async function main() {
  const database = new URL(process.env.DATABASE_URL);

  assert(
    database.protocol === 'postgresql:' &&
      database.hostname === 'postgres' &&
      database.pathname === '/netguard_smoke' &&
      database.username === 'netguard_smoke',
    'El destino no corresponde a la base smoke esperada',
  );

  const prisma = new PrismaClient({
    adapter: new PrismaPg({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 5000,
    }),
  });

  const username = 'smoke-auth-' + randomBytes(12).toString('hex');
  const password = randomBytes(24).toString('hex');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  let userId;

  try {
    const user = await prisma.user.create({
      data: {
        username,
        passwordHash: `scrypt$${salt}$${hash}`,
        isActive: true,
      },
      select: { id: true },
    });
    userId = user.id;

    for (const path of ['/nodes', '/audits']) {
      await request(path, 401);
    }
    console.log('PASS: endpoints protegidos rechazan ausencia de JWT');

    await request('/nodes', 401, {
      headers: { Authorization: 'Bearer smoke-invalid-token' },
    });
    console.log('PASS: JWT inválido rechazado');

    const missingUsername = 'smoke-absent-' + randomBytes(12).toString('hex');

    for (const [name, pass] of [
      [username, password + '-wrong'],
      [missingUsername, password],
    ]) {
      const denied = await request('/auth/login', 401, loginBody(name, pass));
      assert(denied.message === 'Invalid credentials', 'Error de login inesperado');
      assert(!('accessToken' in denied), 'Login rechazado expone un token');
    }
    console.log('PASS: contraseña incorrecta y usuario inexistente rechazados');

    const login = await request('/auth/login', 200, loginBody(username, password));

    assert(
      typeof login.accessToken === 'string' && login.accessToken.length > 0,
      'Falta accessToken',
    );
    assert(login.tokenType === 'Bearer', 'tokenType inesperado');
    assert(
      Number.isFinite(login.expiresIn) && login.expiresIn > 0,
      'expiresIn inválido',
    );
    assert(
      login.user?.id === userId && login.user?.username === username,
      'Identidad de login incorrecta',
    );
    assert(
      !('passwordHash' in login) && !('passwordHash' in login.user),
      'El login expone passwordHash',
    );
    console.log('PASS: login válido con identidad y respuesta esperadas');

    const headers = { Authorization: `Bearer ${login.accessToken}` };

    const nodes = await request('/nodes', 200, { headers });
    assert(Array.isArray(nodes), 'Respuesta de nodos inesperada');

    const audits = await request('/audits', 200, { headers });
    assert(Array.isArray(audits.items), 'Respuesta de auditorías inesperada');

    console.log('PASS: JWT atraviesa NGINX y permite acceso protegido');
  } finally {
    try {
      if (userId) {
        const removed = await prisma.user.deleteMany({
          where: { id: userId, username },
        });
        assert(removed.count === 1, 'No se confirmó la eliminación del usuario');

        const remaining = await prisma.user.findUnique({
          where: { id: userId },
        });
        assert(remaining === null, 'El usuario temporal sigue presente');
        console.log('PASS: usuario temporal eliminado');
      }
    } finally {
      await prisma.$disconnect();
    }
  }

  console.log('Smoke de autenticación REST aprobado.');
}

main().catch((error) => {
  if (error?.code === 'ERR_ASSERTION') {
    console.error(`FAIL: ${error.message}`);
  } else {
    console.error('FAIL: smoke de autenticación REST; detalles sensibles omitidos.');
  }
  process.exitCode = 1;
});