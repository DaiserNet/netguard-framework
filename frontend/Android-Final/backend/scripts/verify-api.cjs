'use strict';

// Run only against the disposable database provisioned by the integration job.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { WebSocket } = require('ws');

async function main() {
  const database = new URL(process.env.DATABASE_URL);
  assert.equal(database.hostname, '127.0.0.1');
  assert.equal(database.port, '15432');
  assert.equal(database.pathname, '/netguard_ci');
  assert.equal(database.username, 'netguard_ci');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: database.href }) });
  const username = 'ci-' + randomBytes(8).toString('hex');
  const password = randomBytes(24).toString('hex');
  let user;
  const app = spawn(process.execPath, ['dist/main.js'], {
    cwd: require('node:path').resolve(__dirname, '..'),
    env: { ...process.env, HOST: '127.0.0.1', PORT: '13000' },
    stdio: 'ignore',
  });
  let appError;
  app.on('error', error => { appError = error; });
  const base = 'http://127.0.0.1:13000/api/v1';
  const request = async (path, status, options = {}) => {
    const response = await fetch(base + path, { ...options, signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, status, path);
    return response.json();
  };
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (appError) throw appError;
      assert.equal(app.exitCode, null, 'Backend exited before readiness');
      try {
        const health = await request('/health', 200);
        assert.equal(health.services.database, 'up');
        assert.equal(health.services.mqtt, 'up');
        ready = true;
        break;
      } catch { await new Promise(resolve => setTimeout(resolve, 500)); }
    }
    assert(ready, 'Backend readiness timeout');
    user = await prisma.user.create({ data: {
      username, passwordHash: await require('bcrypt').hash(password, 10), isActive: true,
    } });
    await request('/nodes', 401);
    await request('/audits', 401);
    const login = pass => request('/auth/login', pass === password ? 200 : 401, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: pass }),
    });
    await login(password + '-wrong');
    const auth = await login(password);
    assert.equal(auth.user.id, user.id);
    assert(auth.access_token);
    assert(!('passwordHash' in auth.user));
    const headers = { Authorization: `Bearer ${auth.access_token}` };
    assert(Array.isArray(await request('/nodes', 200, { headers })));
    assert(Array.isArray(await request('/audits', 200, { headers })));
    assert.equal((await request('/auth/me', 200, { headers })).id, user.id);
    await new Promise((resolve, reject) => {
      const ws = new WebSocket('ws://127.0.0.1:13000/ws');
      const timer = setTimeout(() => finish(new Error('WebSocket timeout')), 5000);
      function finish(error) { clearTimeout(timer); ws.terminate(); error ? reject(error) : resolve(); }
      ws.on('error', finish);
      ws.on('open', () => ws.send(JSON.stringify({ event: 'ping', data: {} })));
      ws.on('message', bytes => {
        try { assert.equal(JSON.parse(bytes).event, 'pong'); finish(); } catch (error) { finish(error); }
      });
    });
    console.log('PASS: real PostgreSQL, health, JWT, protected REST endpoints and WebSocket ping/pong');
  } finally {
    app.kill('SIGTERM');
    const timer = setTimeout(() => app.kill('SIGKILL'), 5000);
    if (app.exitCode === null && app.signalCode === null) await new Promise(resolve => app.once('exit', resolve));
    clearTimeout(timer);
    try { if (user) await prisma.user.delete({ where: { id: user.id } }); }
    finally { await prisma.$disconnect(); }
  }
}
main().catch(error => { console.error('FAIL: API integration:', error.code ?? error.name); process.exitCode = 1; });
