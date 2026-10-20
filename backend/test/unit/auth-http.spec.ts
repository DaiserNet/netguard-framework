import { Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { randomBytes } from 'node:crypto';
import { AuthModule } from '../../src/modules/auth/auth.module';
import { PrismaService } from '../../src/shared/infrastructure/persistence/prisma.service';
import { CryptoPasswordHasher } from '../../src/modules/auth/infrastructure/adapters/crypto-password-hasher.adapter';
import { TOKEN_SERVICE_PORT, type TokenServicePort } from '../../src/modules/auth/application/ports/token-service.port';
import { AuditsController } from '../../src/modules/audits/infrastructure/http/audits.controller';
import { GetAuditByIdUseCase } from '../../src/modules/audits/application/get-audit-by-id.use-case';
import { ListAuditHistoryUseCase } from '../../src/modules/audits/application/list-audit-history.use-case';
import { HealthController } from '../../src/shared/infrastructure/http/health.controller';
import { CheckHealthUseCase } from '../../src/modules/health/application/check-health.use-case';
import { NodesController } from '../../src/modules/nodes/infrastructure/http/nodes.controller';
import { RegisterNodeUseCase } from '../../src/modules/nodes/application/register-node.use-case';
import { TestExecutionsController } from '../../src/modules/test-cases/infrastructure/http/test-executions.controller';
import { ExecuteTestCaseUseCase } from '../../src/modules/test-cases/application/execute-test-case.use-case';
import { auditFixture } from './fixtures/audit-evidence.fixture';

// Real AuthModule wiring, guard, login, hashing and JWT; no database or broker.
jest.mock('../../src/shared/infrastructure/persistence/prisma.service', () => ({
  PrismaService: class { user = { findUnique: jest.fn() }; },
}));

const history = { list: jest.fn() };
const evidence = { findByAuditId: jest.fn() };
const registration = { execute: jest.fn() };
const execution = { execute: jest.fn() };
const health = { execute: jest.fn() };

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true, ignoreEnvVars: true,
    load: [() => ({ JWT_SECRET: randomBytes(32).toString('hex'), JWT_EXPIRES_IN: '3600s' })] }), AuthModule],
  controllers: [AuditsController, HealthController, NodesController, TestExecutionsController],
  providers: [
    { provide: ListAuditHistoryUseCase, useValue: new ListAuditHistoryUseCase(history) },
    { provide: GetAuditByIdUseCase, useValue: new GetAuditByIdUseCase(evidence) },
    { provide: RegisterNodeUseCase, useValue: registration },
    { provide: ExecuteTestCaseUseCase, useValue: execution },
    { provide: CheckHealthUseCase, useValue: health },
  ],
})
class ProbeModule {}

describe('HU-018 real HTTP protection with stubs', () => {
  let app: INestApplication;
  let base: string;
  let token: string;
  let findUser: jest.SpyInstance;
  const password = randomBytes(24).toString('hex');
  const now = new Date('2026-09-06T12:00:00Z');
  let passwordHash: string;
  const audit = auditFixture();

  beforeAll(async () => {
    app = await NestFactory.create(ProbeModule, { logger: false, abortOnError: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    base = (await app.getUrl()) + '/api/v1';
    passwordHash = await new CryptoPasswordHasher().hash(password);
    token = await app.get<TokenServicePort>(TOKEN_SERVICE_PORT).sign({ sub: 'operator-id', username: 'operator' });
  });
  beforeEach(() => {
    findUser = jest.spyOn(app.get(PrismaService).user, 'findUnique').mockResolvedValue({
      id: 'operator-id', username: 'operator', passwordHash, isActive: true, createdAt: now, updatedAt: now,
    });
    history.list.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 });
    evidence.findByAuditId.mockResolvedValue(audit);
    health.execute.mockResolvedValue({ status: 'ok', services: { backend: 'up', postgres: 'up', mqtt: 'disabled' } });
    registration.execute.mockResolvedValue({ nodeId: 'esp-test', firmwareVersion: '1.0', ip: '192.0.2.1',
      logicalSegment: 'lab', registeredAt: now, createdAt: now, updatedAt: now });
    execution.execute.mockResolvedValue({ executionId: 'execution', testCaseId: 'case', nodeId: 'esp-test',
      status: 'SENT', createdAt: now, sentAt: now });
  });
  afterAll(async () => { await app?.close(); });

  const request = (route: string, authorization?: string, body?: unknown) => fetch(base + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5000),
  });

  it('public login returns a usable JWT and only public user data', async () => {
    const response = await request('/auth/login', undefined, { username: 'operator', password });
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const body = await response.json() as { accessToken: string; user: unknown };
    expect(body.user).toEqual({ id: 'operator-id', username: 'operator' });
    expect(JSON.stringify(body)).not.toContain(passwordHash);
    expect((await request('/audits', 'Bearer ' + body.accessToken)).status).toBe(200);
  });
  it('missing, wrong-password and inactive users return identical public 401 responses', async () => {
    const bad = await request('/auth/login', undefined, { username: 'operator', password: 'wrong' });
    findUser.mockResolvedValueOnce(null);
    const absent = await request('/auth/login', undefined, { username: 'missing', password });
    findUser.mockResolvedValueOnce({ id: 'operator-id', username: 'operator', passwordHash, isActive: false, createdAt: now, updatedAt: now });
    const inactive = await request('/auth/login', undefined, { username: 'operator', password });
    expect([bad.status, absent.status, inactive.status]).toEqual([401, 401, 401]);
    const expected: unknown = await bad.json();
    expect(await absent.json()).toEqual(expected);
    expect(await inactive.json()).toEqual(expected);
  });
  it('sanitizes adapter failures and rejects invalid login DTOs', async () => {
    findUser.mockRejectedValueOnce(new Error('private-password-and-connection'));
    const failed = await request('/auth/login', undefined, { username: 'operator', password });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain('private-password');
    expect((await request('/auth/login', undefined, { username: 1, password })).status).toBe(400);
  });
  it.each(['/audits', '/audits/audit', '/test-cases/11111111-1111-4111-8111-111111111111/execute'])('blocks %s before calling business logic', async route => {
    const body = route.endsWith('execute') ? { nodeId: 'esp-test' } : undefined;
    expect((await request(route, undefined, body)).status).toBe(401);
    expect((await request(route, 'Bearer invalid', body)).status).toBe(401);
    expect(history.list).not.toHaveBeenCalled();
    expect(evidence.findByAuditId).not.toHaveBeenCalled();
    expect(execution.execute).not.toHaveBeenCalled();
  });
  it('preserves HU-013 evidence and HU-016 pagination behind JWT', async () => {
    const snapshot = JSON.stringify(audit);
    const detail = await request('/audits/' + audit.auditId, 'Bearer ' + token);
    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual(await app.get(AuditsController).findById(audit.auditId));
    const listed = await request('/audits', 'Bearer ' + token);
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
    expect(JSON.stringify(audit)).toBe(snapshot);
  });
  it('preserves HU-008 execution arguments and response behind JWT', async () => {
    const response = await request('/test-cases/11111111-1111-4111-8111-111111111111/execute', 'Bearer ' + token, { nodeId: 'esp-test' });
    expect(response.status).toBe(201);
    expect(execution.execute).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 'esp-test');
  });
  it('keeps readiness, liveness and HU-003 registration public', async () => {
    expect((await request('/health')).status).toBe(200);
    expect((await request('/health/live')).status).toBe(200);
    const response = await request('/nodes/register', undefined, { node_id: 'esp-test', firmware_version: '1.0', ip: '192.0.2.1', logical_segment: 'lab' });
    expect(response.status).toBe(200);
    expect(registration.execute).toHaveBeenCalledWith({ nodeId: 'esp-test', firmwareVersion: '1.0', ip: '192.0.2.1', logicalSegment: 'lab' });
  });
  it('rejects an expired JWT through HTTP', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 3600000);
    expect((await request('/audits', 'Bearer ' + token)).status).toBe(401);
    expect(history.list).not.toHaveBeenCalled();
  });
});
