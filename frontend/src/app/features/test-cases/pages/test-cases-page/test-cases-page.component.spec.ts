import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NodesFacade } from '../../../nodes/facades/nodes.facade';
import { Esp32Node } from '../../../nodes/models/node.model';
import { TestCasesFacade } from '../../facades/test-cases.facade';
import { CreateTestCaseRequest, TestCase } from '../../models/test-case.model';
import { TestCasesPageComponent } from './test-cases-page.component';

describe('TestCasesPageComponent', () => {
  let fixture: ComponentFixture<TestCasesPageComponent>;
  let component: TestCasesPageComponent;

  const mockNodes: Esp32Node[] = [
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
  ];

  const mockCases: TestCase[] = [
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
  ];

  let mockTestCasesFacade: {
    loadTestCases: ReturnType<typeof vi.fn>;
    createTestCase: ReturnType<typeof vi.fn>;
    clearMessages: ReturnType<typeof vi.fn>;
    testCases: ReturnType<typeof signal<TestCase[]>>;
    isSubmitting: ReturnType<typeof signal<boolean>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    successMessage: ReturnType<typeof signal<string | null>>;
    totalCount: ReturnType<typeof signal<number>>;
  };

  let mockNodesFacade: {
    loadNodes: ReturnType<typeof vi.fn>;
    nodes: ReturnType<typeof signal<Esp32Node[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
  };

  beforeEach(async () => {
    mockTestCasesFacade = {
      loadTestCases: vi.fn(),
      createTestCase: vi.fn().mockReturnValue(of(mockCases[0])),
      clearMessages: vi.fn(),
      testCases: signal(mockCases),
      isSubmitting: signal(false),
      isLoading: signal(false),
      error: signal(null),
      successMessage: signal(null),
      totalCount: signal(1),
    };

    mockNodesFacade = {
      loadNodes: vi.fn(),
      nodes: signal(mockNodes),
      isLoading: signal(false),
      error: signal(null),
    };

    await TestBed.configureTestingModule({
      imports: [TestCasesPageComponent],
      providers: [
        provideRouter([]),
        { provide: TestCasesFacade, useValue: mockTestCasesFacade },
        { provide: NodesFacade, useValue: mockNodesFacade },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TestCasesPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should reload nodes and test cases on init', () => {
    expect(mockNodesFacade.loadNodes).toHaveBeenCalled();
    expect(mockTestCasesFacade.loadTestCases).toHaveBeenCalled();
  });

  it('should render page title and case count', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Casos de prueba');
    expect(el.textContent).toContain('Casos registrados');
    expect(el.textContent).toContain('1 casos');
  });

  it('should delegate formSubmit to facade.createTestCase', () => {
    const request: CreateTestCaseRequest = {
      auditId: 'audit-01',
      sourceNodeId: 'esp32-01',
      targetId: 'db-server',
      protocol: 'TCP',
      port: 5432,
      vector: 'CONNECTIVITY',
      expectedResult: 'BLOCKED',
    };

    component.onFormSubmit(request);
    expect(mockTestCasesFacade.createTestCase).toHaveBeenCalledWith(request);
  });

  it('should display success notification when successMessage is set', () => {
    mockTestCasesFacade.successMessage.set('Caso de prueba creado con éxito');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Caso de prueba creado con éxito');
  });

  it('should display error notification when error is set', () => {
    mockTestCasesFacade.error.set('Error de validación');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Error de validación');
  });

  it('disables refresh while either nodes or cases are loading', () => {
    mockNodesFacade.isLoading.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.refresh-button') as HTMLButtonElement).disabled).toBe(true);
    mockNodesFacade.isLoading.set(false);
    mockTestCasesFacade.isLoading.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.refresh-button') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows node loading errors with a dedicated retry', () => {
    mockNodesFacade.error.set('Sin conexión');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No se pudieron cargar los nodos: Sin conexión');
    const button = fixture.nativeElement.querySelector('.retry-button') as HTMLButtonElement;
    mockNodesFacade.loadNodes.mockClear();
    button.click();
    expect(mockNodesFacade.loadNodes).toHaveBeenCalledOnce();
  });

  it('consumes submission errors already displayed by the facade', () => {
    mockTestCasesFacade.createTestCase.mockReturnValue(throwError(() => new Error('Error de validación')));
    component.onFormSubmit({ auditId: 'audit-01', sourceNodeId: 'esp32-01', targetId: 'db-server', protocol: 'TCP', port: 5432, vector: 'CONNECTIVITY', expectedResult: 'BLOCKED' });
    expect(mockTestCasesFacade.createTestCase).toHaveBeenCalledOnce();
  });
});
