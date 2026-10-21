import { TestCase } from '../../src/modules/test-cases/domain/entities/test-case';
import { ExpectedResult, VALID_EXPECTED_RESULTS } from '../../src/modules/test-cases/domain/enums/expected-result';
import { TestVector, VALID_TEST_VECTORS } from '../../src/modules/test-cases/domain/enums/test-vector';
import {
  InvalidExpectedResultError,
  InvalidPortError,
  InvalidTestCaseError,
  InvalidVectorError,
} from '../../src/modules/test-cases/domain/errors/test-case.errors';
import {
  validateExpectedResult,
  validateLabel,
  validatePort,
  validateTestCaseInput,
  validateTestVector,
} from '../../src/modules/test-cases/domain/test-case-validation';

describe('TestCase Domain Invariants', () => {
  describe('ExpectedResult enum & validation', () => {
    it('defines exactly ALLOWED, BLOCKED, UNREACHABLE without execution results like PASS/FAIL', () => {
      expect(VALID_EXPECTED_RESULTS).toEqual(['ALLOWED', 'BLOCKED', 'UNREACHABLE']);
    });

    it.each(VALID_EXPECTED_RESULTS)('accepts valid expected result: %s', (result) => {
      expect(validateExpectedResult(result)).toBe(result);
    });

    it.each(['PASS', 'FAIL', 'ERROR', 'UNKNOWN', 'allowed', '', null, undefined, 123])(
      'rejects invalid expected result: %p',
      (invalid) => {
        expect(() => validateExpectedResult(invalid)).toThrow(InvalidExpectedResultError);
      },
    );
  });

  describe('TestVector enum & validation', () => {
    it('defines CONNECTIVITY, RECONNAISSANCE, TLS_AUDIT', () => {
      expect(VALID_TEST_VECTORS).toEqual(['CONNECTIVITY', 'RECONNAISSANCE', 'TLS_AUDIT']);
    });

    it.each(VALID_TEST_VECTORS)('accepts valid test vector: %s', (vector) => {
      expect(validateTestVector(vector)).toBe(vector);
    });

    it.each(['EXPLOIT', 'DOS', 'connectivity', '', null, undefined, 1])(
      'rejects invalid test vector: %p',
      (invalid) => {
        expect(() => validateTestVector(invalid)).toThrow(InvalidVectorError);
      },
    );
  });

  describe('Port validation rules', () => {
    it('accepts minimum valid port 1', () => {
      expect(validatePort(1, TestVector.CONNECTIVITY)).toBe(1);
    });

    it('accepts maximum valid port 65535', () => {
      expect(validatePort(65535, TestVector.CONNECTIVITY)).toBe(65535);
    });

    it.each([0, -1, 65536, 70000, 443.5, Number.NaN, '443', {}, true])(
      'rejects invalid port values: %p',
      (invalid) => {
        expect(() => validatePort(invalid, TestVector.CONNECTIVITY)).toThrow(InvalidPortError);
      },
    );

    it('requires port when vector is CONNECTIVITY', () => {
      expect(() => validatePort(undefined, TestVector.CONNECTIVITY)).toThrow(InvalidPortError);
      expect(() => validatePort(null, TestVector.CONNECTIVITY)).toThrow(InvalidPortError);
    });

    it('allows omitting port when vector is TLS_AUDIT or RECONNAISSANCE', () => {
      expect(validatePort(undefined, TestVector.TLS_AUDIT)).toBeNull();
      expect(validatePort(null, TestVector.TLS_AUDIT)).toBeNull();
      expect(validatePort(undefined, TestVector.RECONNAISSANCE)).toBeNull();
      expect(validatePort(null, TestVector.RECONNAISSANCE)).toBeNull();
    });

    it('still validates port range when port is provided for TLS_AUDIT or RECONNAISSANCE', () => {
      expect(validatePort(80, TestVector.RECONNAISSANCE)).toBe(80);
      expect(() => validatePort(0, TestVector.RECONNAISSANCE)).toThrow(InvalidPortError);
      expect(() => validatePort(99999, TestVector.TLS_AUDIT)).toThrow(InvalidPortError);
    });
  });

  describe('Label / Identifier validation', () => {
    it('accepts valid labels within maximum length', () => {
      expect(validateLabel('AUD-001', 'auditId', 100)).toBe('AUD-001');
      expect(validateLabel('node-1', 'sourceNodeId', 50)).toBe('node-1');
    });

    it.each(['', '   ', 'a'.repeat(101), '\n', '\0', null, undefined, 123])(
      'rejects empty, whitespace-only, over-length or non-string labels: %p',
      (invalid) => {
        expect(() => validateLabel(invalid, 'field', 100)).toThrow(InvalidTestCaseError);
      },
    );
  });

  describe('validateTestCaseInput payload verification', () => {
    const valid = {
      auditId: 'AUD-001',
      sourceNodeId: 'esp32-node-01',
      targetId: 'server-target-01',
      protocol: 'TCP',
      port: 443,
      vector: TestVector.CONNECTIVITY,
      expectedResult: ExpectedResult.BLOCKED,
    };

    it('validates and returns typed input for valid payload', () => {
      const result = validateTestCaseInput(valid);
      expect(result).toEqual({
        auditId: 'AUD-001',
        sourceNodeId: 'esp32-node-01',
        targetId: 'server-target-01',
        protocol: 'TCP',
        port: 443,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.BLOCKED,
      });
    });

    it('supports snake_case keys as fallback', () => {
      const snakeCase = {
        audit_id: 'AUD-002',
        source_node_id: 'esp32-node-02',
        target_id: 'server-target-02',
        protocol: 'HTTP',
        port: 80,
        vector: TestVector.CONNECTIVITY,
        expected_result: ExpectedResult.ALLOWED,
      };
      const result = validateTestCaseInput(snakeCase);
      expect(result.auditId).toBe('AUD-002');
      expect(result.sourceNodeId).toBe('esp32-node-02');
      expect(result.targetId).toBe('server-target-02');
      expect(result.expectedResult).toBe(ExpectedResult.ALLOWED);
    });

    it.each([null, undefined, 'string', 123, []])(
      'rejects non-object root inputs: %p',
      (invalid) => {
        expect(() => validateTestCaseInput(invalid)).toThrow(InvalidTestCaseError);
      },
    );
  });

  describe('TestCase entity construction', () => {
    it('constructs an immutable TestCase entity preserving all fields', () => {
      const now = new Date('2026-09-06T10:00:00Z');
      const testCase = new TestCase({
        id: '47d79b29-e85d-4f7f-a63e-f1b9b1d9df30',
        auditId: 'AUD-001',
        sourceNodeId: 'ESP32-01',
        targetId: 'TARGET-01',
        protocol: 'TCP',
        port: 443,
        vector: TestVector.CONNECTIVITY,
        expectedResult: ExpectedResult.BLOCKED,
        createdAt: now,
      });

      expect(testCase.id).toBe('47d79b29-e85d-4f7f-a63e-f1b9b1d9df30');
      expect(testCase.auditId).toBe('AUD-001');
      expect(testCase.sourceNodeId).toBe('ESP32-01');
      expect(testCase.targetId).toBe('TARGET-01');
      expect(testCase.protocol).toBe('TCP');
      expect(testCase.port).toBe(443);
      expect(testCase.vector).toBe(TestVector.CONNECTIVITY);
      expect(testCase.expectedResult).toBe(ExpectedResult.BLOCKED);
      expect(testCase.createdAt).toBe(now);
    });
  });
});
