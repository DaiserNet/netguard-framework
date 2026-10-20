import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { TestCase } from '../../models/test-case.model';
import { TestCaseListComponent } from './test-case-list.component';

@Component({
  standalone: true,
  imports: [TestCaseListComponent],
  template: `<app-test-case-list [testCases]="cases()" />`,
})
class TestHostComponent {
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
    {
      id: 'tc-02',
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'web-server',
      protocol: 'HTTP',
      port: null,
      vector: 'RECONNAISSANCE',
      expectedResult: 'ALLOWED',
      createdAt: new Date().toISOString(),
    },
  ]);
}

describe('TestCaseListComponent', () => {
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

  it('should render all test case cards by default', () => {
    const cards = fixture.nativeElement.querySelectorAll('app-test-case-card');
    expect(cards.length).toBe(2);
  });

  it('should filter test cases by vector when filter button is clicked', () => {
    const listComp = fixture.debugElement.children[0].componentInstance as TestCaseListComponent;
    listComp.selectedVector.set('CONNECTIVITY');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-test-case-card');
    expect(cards.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('db-server');
    expect(fixture.nativeElement.textContent).not.toContain('web-server');
  });

  it('should filter test cases by search term', () => {
    const listComp = fixture.debugElement.children[0].componentInstance as TestCaseListComponent;
    listComp.searchTerm.set('web-server');
    fixture.detectChanges();

    const cards = fixture.nativeElement.querySelectorAll('app-test-case-card');
    expect(cards.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('web-server');
  });

  it('restores the catalog when both search and vector filters are reset', () => {
    const listComp = fixture.debugElement.children[0].componentInstance as TestCaseListComponent;
    listComp.searchTerm.set('web-server');
    listComp.selectedVector.set('CONNECTIVITY');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Sin resultados');
    const button = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(el => el.textContent?.includes('Restablecer filtros'))!;
    button.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('app-test-case-card').length).toBe(2);
  });

  it('distinguishes an empty catalog from filtered results', () => {
    host.cases.set([]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aún no hay casos registrados');
    expect(fixture.nativeElement.textContent).not.toContain('Sin resultados');
  });
});
