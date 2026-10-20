import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../../nodes/models/node.model';
import { TestCase } from '../../../test-cases/models/test-case.model';
import { OrderTestPanelComponent } from './order-test-panel.component';

@Component({
  standalone: true,
  imports: [OrderTestPanelComponent],
  template: `
    <app-order-test-panel
      [activeNodes]="nodes()"
      [selectedNode]="selectedNode()"
      [availableTestCases]="cases()"
      [selectedTestCase]="selectedTestCase()"
      [canDispatch]="canDispatch()"
      [isDispatching]="isDispatching()"
      (selectNode)="onSelectNode($event)"
      (selectTestCase)="onSelectTestCase($event)"
      (dispatch)="onDispatch()"
    />
  `,
})
class TestHostComponent {
  readonly nodes = signal<Esp32Node[]>([
    {
      nodeId: 'esp32-01',
      firmwareVersion: '1.0.0',
      ip: '192.168.10.2',
      logicalSegment: 'VLAN_USERS',
      status: 'ACTIVE',
      lastActivityAt: new Date().toISOString(),
      errorReason: null,
      registeredAt: new Date().toISOString(),
    },
  ]);

  readonly selectedNode = signal<Esp32Node | null>(null);

  readonly cases = signal<TestCase[]>([
    {
      id: 'tc-01',
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      protocol: 'TCP',
      port: 5432,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
      createdAt: new Date().toISOString(),
    },
  ]);

  readonly selectedTestCase = signal<TestCase | null>(null);
  readonly canDispatch = signal(false);
  readonly isDispatching = signal(false);

  readonly onSelectNode = vi.fn();
  readonly onSelectTestCase = vi.fn();
  readonly onDispatch = vi.fn();
}

describe('OrderTestPanelComponent', () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let host: TestHostComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TestHostComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(TestHostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should render active nodes in select', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('esp32-01');
    expect(el.textContent).toContain('VLAN_USERS');
  });

  it('should disable dispatch button when canDispatch is false', () => {
    const btn = fixture.nativeElement.querySelector('button[type="button"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it('should enable dispatch button when canDispatch is true and emit dispatch on click', () => {
    host.canDispatch.set(true);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('button[type="button"]') as HTMLButtonElement;
    expect(btn.disabled).toBe(false);

    btn.click();
    expect(host.onDispatch).toHaveBeenCalled();
  });

  it('should display selected test case preview', () => {
    host.selectedTestCase.set(host.cases()[0]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('esp32-01 → db-server');
    expect(el.textContent).toContain('5432');
  });
});
