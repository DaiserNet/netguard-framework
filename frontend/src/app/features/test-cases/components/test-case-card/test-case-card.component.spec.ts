import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestCase } from '../../models/test-case.model';
import { TestCaseCardComponent } from './test-case-card.component';

@Component({
  standalone: true,
  imports: [TestCaseCardComponent],
  template: `<app-test-case-card [testCase]="testCase()" />`,
})
class TestHostComponent {
  readonly testCase = signal<TestCase>({
    id: 'tc-001',
    auditId: 'audit-sec-01',
    sourceNodeId: 'esp32-01',
    targetId: 'db-server',
    protocol: 'TCP',
    port: 5432,
    vector: 'CONNECTIVITY',
    expectedResult: 'BLOCKED',
    createdAt: new Date().toISOString(),
  });
}

describe('TestCaseCardComponent', () => {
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

  it('should render test case route and parameters', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('esp32-01');
    expect(el.textContent).toContain('db-server');
    expect(el.textContent).toContain('TCP');
    expect(el.textContent).toContain(':5432');
    expect(el.textContent).toContain('CONNECTIVITY');
    expect(el.textContent).toContain('BLOCKED');
  });

  it('should apply appropriate classes for vector and expectedResult', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.vec-connectivity')).not.toBeNull();
    expect(el.querySelector('.exp-blocked')).not.toBeNull();
  });
});
