'use strict';

const assert = require('node:assert/strict');

const base = new URL('http://frontend:8080');

async function get(path, expectedStatus, expectedType) {
  const response = await fetch(new URL(path, base), {
    redirect: 'manual',
    signal: AbortSignal.timeout(5000),
  });

  assert(
    response.status === expectedStatus,
    `${path}: HTTP ${response.status}; esperado ${expectedStatus}`,
  );

  if (expectedType) {
    assert(
      expectedType.test(response.headers.get('content-type') ?? ''),
      `${path}: Content-Type inesperado`,
    );
  }

  return response.text();
}

async function main() {
  const index = await get('/index.html', 200, /text\/html/i);

  assert(/<!doctype html/i.test(index), 'index.html no contiene HTML esperado');
  assert(
    (await get('/', 200, /text\/html/i)) === index,
    'La raíz no entrega index.html',
  );
  console.log('PASS: raíz e index.html');

  for (const path of ['/login', '/dashboard', '/audits']) {
    assert(
      (await get(path, 200, /text\/html/i)) === index,
      `${path}: no recupera index.html`,
    );
  }
  console.log('PASS: recuperación SPA en rutas profundas');

  const assets = [...new Set(
    [...index.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)]
      .map((match) => match[1]),
  )];

  assert(assets.some((asset) => asset.endsWith('.js')), 'Falta referencia JS');
  assert(assets.some((asset) => asset.endsWith('.css')), 'Falta referencia CSS');

  for (const asset of assets) {
    const url = new URL(asset, base);
    assert(url.origin === base.origin, 'Recurso fuera del origen del frontend');

    const type = asset.endsWith('.css')
      ? /text\/css/i
      : /(?:application|text)\/javascript/i;

    const body = await get(url.href, 200, type);
    assert(body.trim().length > 0, `${asset}: recurso vacío`);
    console.log(`PASS: recurso ${asset}`);
  }

  for (const extension of ['js', 'css', 'png']) {
    await get(`/__netguard_smoke_missing__.${extension}`, 404);
  }
  console.log('PASS: recursos inexistentes devuelven 404');

  const health = JSON.parse(
    await get('/api/v1/health', 200, /application\/json/i),
  );

  assert(health.status === 'ok', 'Health no devuelve status=ok');

  for (const service of ['backend', 'postgres', 'mqtt']) {
    assert(
      health.services?.[service] === 'up',
      `Health: ${service} no está up`,
    );
  }
  console.log('PASS: proxy REST y salud de los tres componentes');
  console.log('Smoke HTTP aprobado.');
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
});