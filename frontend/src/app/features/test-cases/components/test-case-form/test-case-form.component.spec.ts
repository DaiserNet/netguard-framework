import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Esp32Node } from '../../../nodes/models/node.model';
import { CreateTestCaseRequest } from '../../models/test-case.model';
import { TestCaseFormComponent } from './test-case-form.component';

@Component({
  standalone: true,
  imports: [TestCaseFormComponent],
  template: `
    <app-test-case-form
      [availableNodes]="nodes()"
      [isSubmitting]="isSubmitting()"
      [nodesLoading]="nodesLoading()"
      (formSubmit)="onFormSubmit($event)"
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

  readonly isSubmitting = signal(false);
  readonly nodesLoading = signal(false);
  readonly onFormSubmit = vi.fn();
}

describe('TestCaseFormComponent', () => {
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

  it('should initialize form with defaults and populate available nodes in select', () => {
    const select = fixture.nativeElement.querySelector('select[formControlName="sourceNodeId"]');
    expect(select).not.toBeNull();
    expect(select.textContent).toContain('esp32-01');
  });

  it('should require port when vector is CONNECTIVITY', () => {
    const formComp = fixture.debugElement.children[0].componentInstance as TestCaseFormComponent;
    expect(formComp.isConnectivity()).toBe(true);

    formComp.form.patchValue({
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      protocol: 'TCP',
      port: null,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
    });

    expect(formComp.form.get('port')?.valid).toBe(false);
    expect(formComp.form.valid).toBe(false);
  });

  it('should make port optional/null when vector is RECONNAISSANCE', () => {
    const formComp = fixture.debugElement.children[0].componentInstance as TestCaseFormComponent;
    formComp.form.patchValue({
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      protocol: 'TCP',
      vector: 'RECONNAISSANCE',
      expectedResult: 'ALLOWED',
    });
    formComp.onVectorChange();

    expect(formComp.isConnectivity()).toBe(false);
    expect(formComp.form.get('port')?.valid).toBe(true);
    expect(formComp.form.get('port')?.value).toBeNull();
    expect(formComp.form.valid).toBe(true);
  });

  it('should emit formSubmit with CreateTestCaseRequest when valid form is submitted', () => {
    const formComp = fixture.debugElement.children[0].componentInstance as TestCaseFormComponent;
    formComp.form.patchValue({
      auditId: 'audit-2026-01',
      sourceNodeId: 'esp32-01',
      targetId: 'database-server',
      protocol: 'tcp',
      port: 5432,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
    });

    formComp.onSubmit();

    expect(host.onFormSubmit).toHaveBeenCalledWith({
      auditId: 'audit-2026-01',
      sourceNodeId: 'esp32-01',
      targetId: 'database-server',
      protocol: 'TCP',
      port: 5432,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
    });
  });

  it('prevents submitting a valid form while the node inventory is loading', () => {
    const formComp = fixture.debugElement.children[0].componentInstance as TestCaseFormComponent;
    formComp.form.patchValue({ auditId: 'audit-01', sourceNodeId: 'esp32-01', targetId: 'db-server', protocol: 'TCP', port: 443 });
    host.nodesLoading.set(true);
    fixture.detectChanges();
    formComp.onSubmit();
    expect(host.onFormSubmit).not.toHaveBeenCalled();
    expect((fixture.nativeElement.querySelector('.submit-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('locks parameters and prevents duplicate requests while submitting', () => {
    const formComp = fixture.debugElement.children[0].componentInstance as TestCaseFormComponent;
    formComp.form.patchValue({ auditId: 'audit-01', sourceNodeId: 'esp32-01', targetId: 'db-server', protocol: 'TCP', port: 443 });
    host.isSubmitting.set(true);
    fixture.detectChanges();
    formComp.onSubmit();
    expect(host.onFormSubmit).not.toHaveBeenCalled();
    expect((fixture.nativeElement.querySelector('.form-fields') as HTMLFieldSetElement).disabled).toBe(true);
  });

  it('updates the save button after native field changes without a vector change', async () => {
    const source = fixture.nativeElement.querySelector('#sourceNodeSelect') as HTMLSelectElement;
    source.value = 'esp32-01';
    source.dispatchEvent(new Event('change'));
    const target = fixture.nativeElement.querySelector('#targetIdInput') as HTMLInputElement;
    target.value = 'db-server';
    target.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    const button = fixture.nativeElement.querySelector('.submit-btn') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    const port = fixture.nativeElement.querySelector('#portInput') as HTMLInputElement;
    port.value = '0';
    port.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
  });
});
