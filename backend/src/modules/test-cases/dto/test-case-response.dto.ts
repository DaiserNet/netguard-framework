import { ExecutionStatus, ExpectedResult, TestVector } from '../../../generated/prisma/client';
import type { AuditCommandVector, DnsRecordType } from '../catalog/capabilities.catalog';

export interface AuditCommandParameters {
  timeoutMs: number;
  commandId?: string;
  contractVersion?: string;
  expiresAt?: string;
  ports?: number[];
  dnsQuery?: {
    domain: string;
    recordType?: DnsRecordType;
  };
  tlsHostname?: string;
  pcapConfig?: {
    interface?: string;
    filter?: string;
    packetCount?: number;
    snaplen?: number;
  };
  [key: string]: unknown;
}

export interface AuditCommandPayload {
  command: 'RUN_AUDIT';
  executionId: string;
  testCaseId: string;
  auditId: string;
  nodeId: string;
  vector: TestVector | AuditCommandVector;
  targetId: string;
  targetIp: string;
  protocol: string;
  port: number | null;
  parameters: AuditCommandParameters;
  timestamp: string;
}

export interface TestCaseResponseDto {
  id: string;
  auditId: string;
  sourceNodeId: string;
  targetId: string;
  targetIp: string | null;
  targetName?: string;
  protocol: string;
  port: number | null;
  vector: TestVector | AuditCommandVector;
  expectedResult: ExpectedResult;
  createdAt: string;
}

export interface TestExecutionResponseDto {
  executionId: string;
  commandId?: string;
  contractVersion?: string;
  expiresAt?: string;
  testCaseId: string;
  nodeId: string;
  status: ExecutionStatus;
  dispatchStatus?: 'DISPATCHED';
  sentAt: string | null;
  createdAt: string;
  command: AuditCommandPayload;
}
