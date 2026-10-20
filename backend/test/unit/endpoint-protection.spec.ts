/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../src/modules/auth/infrastructure/decorators/public.decorator';
import { HealthController } from '../../src/shared/infrastructure/http/health.controller';
import { AuthController } from '../../src/modules/auth/infrastructure/http/auth.controller';
import { NodesController } from '../../src/modules/nodes/infrastructure/http/nodes.controller';
import { AuditsController } from '../../src/modules/audits/infrastructure/http/audits.controller';
import { TestCasesController } from '../../src/modules/test-cases/infrastructure/http/test-cases.controller';
import { TestExecutionsController } from '../../src/modules/test-cases/infrastructure/http/test-executions.controller';

describe('Endpoint Protection Metadata (HU-018 Criteria 3 & 6)', () => {
  const reflector = new Reflector();

  const isPublic = (targetClass: Function, methodName: string): boolean => {
    const handler = (targetClass.prototype as Record<string, Function>)[methodName]!;
    return Boolean(reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [handler, targetClass]));
  };

  describe('Strictly Public Endpoints', () => {
    it('HealthController is marked @Public() for readiness and liveness checks', () => {
      expect(isPublic(HealthController, 'readiness')).toBe(true);
      expect(isPublic(HealthController, 'live')).toBe(true);
    });

    it('AuthController.login is marked @Public() so unauthenticated users can log in', () => {
      expect(isPublic(AuthController, 'login')).toBe(true);
    });

    it('NodesController.register is marked @Public() to preserve ESP32 registration (HU-003)', () => {
      expect(isPublic(NodesController, 'register')).toBe(true);
    });
  });

  describe('Strictly Protected Operations (require valid JWT)', () => {
    it('Audits operations are protected (not public)', () => {
      expect(isPublic(AuditsController, 'findById')).toBe(false);
    });

    it('TestCase operations are protected (not public)', () => {
      expect(isPublic(TestCasesController, 'create')).toBe(false);
      expect(isPublic(TestCasesController, 'findById')).toBe(false);
      expect(isPublic(TestCasesController, 'list')).toBe(false);
    });

    it('Audit/TestCase execution operations are protected (not public)', () => {
      expect(isPublic(TestExecutionsController, 'execute')).toBe(false);
    });

    it('Nodes sensitive queries are protected (not public)', () => {
      expect(isPublic(NodesController, 'list')).toBe(false);
      expect(isPublic(NodesController, 'getById')).toBe(false);
    });
  });
});
