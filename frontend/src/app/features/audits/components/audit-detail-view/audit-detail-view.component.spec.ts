import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditDetail } from '../../models/audit.model';
import { AuditDetailViewComponent } from './audit-detail-view.component';

describe('AuditDetailViewComponent', () => {
  let component: AuditDetailViewComponent;
  let fixture: ComponentFixture<AuditDetailViewComponent>;

  const sampleAuditDetail: AuditDetail = {
    auditId: 'audit-sec-01',
    testCases: [
      {
        id: 'tc-01',
        auditId: 'audit-sec-01',
        sourceNodeId: 'ESP32-01',
        targetId: 'SRV-DB',
        protocol: 'TCP',
        port: 5432,
        vector: 'CONNECTIVITY',
        expectedResult: 'BLOCKED',
        createdAt: '2026-09-06T10:00:00.000Z',
        executions: [
          {
            executionId: 'exec-01',
            testCaseId: 'tc-01',
            nodeId: 'ESP32-01',
            sourceNodeId: 'ESP32-01',
            targetId: 'SRV-DB',
            expectedResult: 'BLOCKED',
            observedResult: 'ALLOWED',
            durationMs: 35,
            updatedAt: '2026-09-06T10:00:05.000Z',
            evaluation: 'FAIL',
            evaluatedAt: '2026-09-06T10:00:05.000Z',
            evaluationTelemetryId: 'telem-01',
            status: 'COMPLETED',
            createdAt: '2026-09-06T10:00:01.000Z',
            sentAt: '2026-09-06T10:00:02.000Z',
            evidence: [],
          },
        ],
      },
      {
        id: 'tc-02',
        auditId: 'audit-sec-01',
        sourceNodeId: 'ESP32-01',
        targetId: 'SRV-WEB',
        protocol: 'TCP',
        port: 80,
        vector: 'CONNECTIVITY',
        expectedResult: 'ALLOWED',
        createdAt: '2026-09-06T10:00:00.000Z',
        executions: [
          {
            executionId: 'exec-02',
            testCaseId: 'tc-02',
            nodeId: 'ESP32-01',
            sourceNodeId: 'ESP32-01',
            targetId: 'SRV-WEB',
            expectedResult: 'ALLOWED',
            observedResult: 'ALLOWED',
            durationMs: 12,
            updatedAt: '2026-09-06T10:00:06.000Z',
            evaluation: 'PASS',
            evaluatedAt: '2026-09-06T10:00:06.000Z',
            evaluationTelemetryId: 'telem-02',
            status: 'COMPLETED',
            createdAt: '2026-09-06T10:00:01.000Z',
            sentAt: '2026-09-06T10:00:02.000Z',
            evidence: [],
          },
        ],
      },
    ],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AuditDetailViewComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(AuditDetailViewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('audit', sampleAuditDetail);
    fixture.detectChanges();
  });

  it('should render audit details, test cases, and computed counts', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('audit-sec-01');
    expect(el.textContent).toContain('tc-01');
    expect(el.textContent).toContain('tc-02');
    expect(el.textContent).toContain('ESP32-01 → SRV-DB');
    expect(component.totalExecutions()).toBe(2);
    expect(component.passCount()).toBe(1);
    expect(component.failCount()).toBe(1);
  });

  it('should render latency and security alert banner for FAIL execution', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('35 ms');
    expect(el.textContent).toContain('Brecha de contención detectada');
  });

  it('should emit close output when close button is clicked', () => {
    let closed = false;
    component.closeRequested.subscribe(() => {
      closed = true;
    });

    const btn = fixture.nativeElement.querySelector(
      '[data-testid="close-detail-btn"]'
    ) as HTMLButtonElement;
    btn.click();

    expect(closed).toBe(true);
  });
});
