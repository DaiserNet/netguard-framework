import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../core/api/api.config';
import { AuthFacade } from '../../core/auth/facades/auth.facade';
import { EdgePageComponent } from './edge-page.component';
const node = {
  nodeId: 'edge-01',
  nodeType: 'ORANGE_PI',
  capabilities: ['TCP_CONNECT', 'DNS_CHECK'],
  firmwareVersion: '2',
  ip: '10.0.0.2',
  logicalSegment: 'LAB',
  status: 'ACTIVE',
  lastActivityAt: '',
  registeredAt: '',
};
const topology = {
  nodes: [
    {
      id: 'asset:dns',
      resourceId: 'dns',
      kind: 'ASSET',
      label: 'DNS',
      type: 'SERVER',
      segmentId: 'LAB',
      status: null,
      ip: '10.0.0.53',
    },
  ],
  edges: [],
};
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
describe('Flujo HTTP real del cliente Edge', () => {
  let fixture: ComponentFixture<EdgePageComponent>;
  let page: EdgePageComponent;
  let http: HttpTestingController;
  function flushInventory() {
    http.expectOne('/api/v1/nodes').flush([node]);
    http.expectOne('/api/v1/topology').flush(topology);
    http.expectOne('/api/v1/audits/history?limit=50').flush([]);
  }
  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [EdgePageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_CONFIG, useValue: { restBaseUrl: '/api/v1', wsUrl: 'ws://localhost/ws' } },
        { provide: AuthFacade, useValue: { isDemo: signal(false) } },
      ],
    });
    fixture = TestBed.createComponent(EdgePageComponent);
    page = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    flushInventory();
    await settle();
    page.draft.nodeId = node.nodeId;
    page.draft.targetId = 'dns';
    page.draft.vector = 'DNS_CHECK';
    page.draft.domain = 'netguard.lab';
    page.draft.timeoutMs = 3000;
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });
  it('crea con el DTO del servidor y reintenta el despacho sin duplicar el caso', async () => {
    const first = page.run();
    http.expectOne('/api/v1/nodes/edge-01').flush(node);
    await settle();
    const create = http.expectOne('/api/v1/test-cases');
    expect(create.request.body).toEqual({
      auditId: page.draft.auditId,
      sourceNodeId: 'edge-01',
      targetId: 'dns',
      vector: 'DNS_CHECK',
      protocol: 'DNS',
      port: 53,
      expectedResult: 'BLOCKED',
    });
    // The persisted vector differs from the command vector for DNS/PCAP.
    create.flush({ id: 'case-01', vector: 'CONNECTIVITY', protocol: 'DNS' });
    await settle();
    const dispatch = http.expectOne('/api/v1/test-cases/case-01/execute');
    expect(dispatch.request.body).toEqual({
      nodeId: 'edge-01',
      vector: 'DNS_CHECK',
      timeoutMs: 3000,
      domain: 'netguard.lab',
      recordType: 'A',
    });
    dispatch.flush({ message: 'Broker no disponible' }, { status: 503, statusText: 'Unavailable' });
    await first;
    expect(page.error()).toContain('case-01');
    expect(page.busy()).toBe(false);
    const retry = page.run();
    http.expectOne('/api/v1/nodes/edge-01').flush(node);
    await settle();
    http.expectNone('/api/v1/test-cases');
    http
      .expectOne('/api/v1/test-cases/case-01/execute')
      .flush({ executionId: 'run-01', testCaseId: 'case-01', nodeId: 'edge-01', status: 'SENT' });
    await settle();
    http
      .expectOne('/api/v1/audits/executions/run-01')
      .flush({
        executionId: 'run-01',
        testCaseId: 'case-01',
        nodeId: 'edge-01',
        status: 'RUNNING',
        vector: 'DNS_CHECK',
        verdict: null,
        pcapEvidences: [],
      });
    await settle();
    flushInventory();
    await retry;
    await settle();
    expect(page.execution()?.executionId).toBe('run-01');
    expect(page.execution()?.verdict).toBeNull();
  });
  it('no crea ni despacha si el nodo ya esta inactivo', async () => {
    const task = page.run();
    http.expectOne('/api/v1/nodes/edge-01').flush({ ...node, status: 'INACTIVE' });
    await task;
    http.expectNone('/api/v1/test-cases');
    expect(page.error()).toContain('activa');
  });
  it('ignora una respuesta tardia de otra ejecucion seleccionada', async () => {
    const first = page.inspect('first');
    const second = page.inspect('second');
    http
      .expectOne('/api/v1/audits/executions/second')
      .flush({ executionId: 'second', status: 'COMPLETED', pcapEvidences: [] });
    await second;
    http
      .expectOne('/api/v1/audits/executions/first')
      .flush({ executionId: 'first', status: 'RUNNING', pcapEvidences: [] });
    await first;
    expect(page.execution()?.executionId).toBe('second');
  });
  it('renderiza sondas, activos y controles de los vectores con datos del servidor', async () => {
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.textContent).toContain('ORANGE_PI');
    expect(element.textContent).toContain('DNS');
    expect(element.querySelectorAll('select[name="vector"] option')).toHaveLength(6);
    const vector = element.querySelector('select[name="vector"]') as HTMLSelectElement;
    vector.value = 'DNS_CHECK';
    vector.dispatchEvent(new Event('change'));
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('input[name="domain"]')).toBeTruthy();
  });
});
