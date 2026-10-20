// Verification script for HU-018: Authentication and protected endpoint access.
// Runs against real PostgreSQL and local HTTP server, isolated from MQTT.
require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, scryptSync } = require('node:crypto');
const { resolve } = require('node:path');
const root = resolve(__dirname, '..');
require('dotenv').config({ path: resolve(root, '.env'), quiet: true });

process.env.MQTT_ENABLED = 'false';
// Ephemeral key used only by this isolated verification process.
process.env.JWT_SECRET = randomBytes(32).toString('hex');
process.env.JWT_EXPIRES_IN = '3600s';

const { ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { WsAdapter } = require('@nestjs/platform-ws');
const { AppModule } = require('../dist/app.module');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client.js');

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derivedKey = scryptSync(password, salt, 64);
  return `scrypt$${salt}$${derivedKey.toString('hex')}`;
}

async function run() {
  const testUsername = `hu018-op-${randomUUID().slice(0, 8)}`;
  const testPassword = randomBytes(24).toString('hex');
  const testNodeId = `esp-h18-${randomUUID().slice(0, 8)}`;
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  const prisma = new PrismaClient({ adapter });

  let app;
  let baseUrl;

  try {
    console.log(`[verify-auth] 1. Preparing test operator user '${testUsername}'...`);
    const passwordHash = hashPassword(testPassword);
    await prisma.user.create({
      data: {
        username: testUsername,
        passwordHash,
        isActive: true,
      },
    });

    console.log('[verify-auth] 2. Bootstrapping application server...');
    app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
    app.useWebSocketAdapter(new WsAdapter(app));
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');

    baseUrl = await app.getUrl();
    console.log(`[verify-auth] Application listening at ${baseUrl}`);

    // Helper fetchers
    async function request(path, options = {}) {
      const response = await fetch(`${baseUrl}/api/v1${path}`, {
        ...options,
        signal: AbortSignal.timeout(10000),
      });
      let body;
      try {
        body = await response.json();
      } catch {
        body = null;
      }
      return { status: response.status, body };
    }

    // Step 3: Login with wrong password -> 401
    console.log('[verify-auth] 3. Testing login with incorrect password...');
    const invalidPassRes = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: 'WrongPassword123!' }),
    });
    assert.equal(invalidPassRes.status, 401, 'Wrong password must return 401');
    assert.equal(invalidPassRes.body.message, 'Invalid credentials');
    console.log('PASS: Login with wrong password returned 401 Unauthorized.');

    // Step 4: Login with non-existent user -> 401
    console.log('[verify-auth] 4. Testing login with non-existent user...');
    const missingUserRes = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nobody-exists-here', password: 'AnyPassword123!' }),
    });
    assert.equal(missingUserRes.status, 401, 'Missing user must return 401');
    assert.equal(missingUserRes.body.message, 'Invalid credentials');
    console.log('PASS: Login with non-existent user returned identical 401 Unauthorized.');

    // Step 5: Valid login -> 200 + token
    console.log('[verify-auth] 5. Testing login with valid credentials...');
    const validLoginRes = await request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: testUsername, password: testPassword }),
    });
    assert.equal(validLoginRes.status, 200, 'Valid login must return 200');
    assert.ok(validLoginRes.body.accessToken, 'Access token must be present');
    assert.equal(validLoginRes.body.tokenType, 'Bearer');
    assert.equal(validLoginRes.body.user.username, testUsername);
    assert.equal(typeof validLoginRes.body.expiresIn, 'number');
    assert.equal(validLoginRes.body.passwordHash, undefined, 'passwordHash must never be exposed');
    assert.equal(validLoginRes.body.user.passwordHash, undefined, 'passwordHash must never be exposed');
    const token = validLoginRes.body.accessToken;
    console.log('PASS: Login succeeded with JWT accessToken and safe user payload.');

    // Step 6: Public endpoint /health without token -> 200
    console.log('[verify-auth] 6. Testing public endpoint GET /health/live without token...');
    const healthRes = await request('/health/live');
    assert.equal(healthRes.status, 200, 'Health live must be public 200');
    console.log('PASS: Public health endpoint accessible without token.');

    const readiness = await request('/health');
    assert.equal(readiness.status, 200, 'Readiness remains public');
    assert.equal((await request('/audits')).status, 401);
    const history = await request('/audits', { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(history.status, 200);
    assert.ok(Array.isArray(history.body.items));
    console.log('PASS: GET /health public; GET /audits rejects missing JWT and accepts valid JWT.');

    // Step 7: Public endpoint /nodes/register without token -> preserves ESP32 registration
    console.log('[verify-auth] 7. Testing public endpoint POST /nodes/register (HU-003) without token...');
    const registerNodeRes = await request('/nodes/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        node_id: testNodeId,
        firmware_version: '1.0.0',
        ip: '192.168.1.100',
        logical_segment: 'lab-segment',
      }),
    });
    assert.equal(registerNodeRes.status, 200, 'Node registration must remain public');
    console.log('PASS: ESP32 auto-registration remains public per HU-003.');
    // Cleanup node
    await prisma.esp32Node.deleteMany({ where: { nodeId: testNodeId } });

    // Step 8: Protected endpoint GET /nodes without token -> 401
    console.log('[verify-auth] 8. Testing protected endpoint GET /nodes without token...');
    const unauthNodesRes = await request('/nodes');
    assert.equal(unauthNodesRes.status, 401, 'GET /nodes must require token');
    console.log('PASS: GET /nodes without token returned 401 Unauthorized.');

    // Step 9: Protected endpoint GET /nodes with valid token -> 200
    console.log('[verify-auth] 9. Testing protected endpoint GET /nodes with valid Bearer token...');
    const authNodesRes = await request('/nodes', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(authNodesRes.status, 200, 'GET /nodes with valid token must return 200');
    assert.ok(Array.isArray(authNodesRes.body));
    console.log('PASS: GET /nodes with valid Bearer token returned 200 OK.');

    // Step 10: Protected endpoint GET /test-cases without token -> 401
    console.log('[verify-auth] 10. Testing protected endpoint GET /test-cases without token...');
    const unauthCasesRes = await request('/test-cases');
    assert.equal(unauthCasesRes.status, 401, 'GET /test-cases without token must return 401');
    console.log('PASS: GET /test-cases without token returned 401 Unauthorized.');

    // Step 11: Protected endpoint GET /test-cases with valid token -> 200
    console.log('[verify-auth] 11. Testing protected endpoint GET /test-cases with valid Bearer token...');
    const authCasesRes = await request('/test-cases', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(authCasesRes.status, 200, 'GET /test-cases with valid token must return 200');
    console.log('PASS: GET /test-cases with valid Bearer token returned 200 OK.');

    // Step 12: Protected endpoint GET /audits/:id without token -> 401
    console.log('[verify-auth] 12. Testing protected endpoint GET /audits/:id without token...');
    const unauthAuditRes = await request('/audits/sample-audit-id');
    assert.equal(unauthAuditRes.status, 401, 'GET /audits/:id without token must return 401');
    console.log('PASS: GET /audits/:id without token returned 401 Unauthorized.');

    // Step 13: Protected endpoint GET /audits/:id with valid token -> passes guard (404 for missing audit, not 401)
    console.log('[verify-auth] 13. Testing protected endpoint GET /audits/:id with valid Bearer token...');
    const authAuditRes = await request('/audits/sample-audit-id', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(authAuditRes.status, 404, 'Authorized request reaches controller, returning 404 for non-existent audit');
    console.log('PASS: GET /audits/:id with Bearer token passed guard successfully.');

    console.log('\n=============================================');
    console.log('ALL HU-018 INTEGRATION CHECKS PASSED');
    console.log('=============================================');
  } finally {
    if (app) await app.close();
    await prisma.esp32Node.deleteMany({ where: { nodeId: testNodeId } });
    // Cleanup test user
    try {
      await prisma.user.deleteMany({ where: { username: testUsername } });
    } catch {
      // Ignore cleanup error
    }
    await prisma.$disconnect();

  }
}

run().catch(() => {
  console.error('[verify-auth] FAILURE: check infrastructure and test assertions; sensitive details suppressed.');
  process.exit(1);
});
