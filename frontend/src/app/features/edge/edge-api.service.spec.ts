import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { describe, it, beforeEach, afterEach, expect } from 'vitest';
import { EdgeApiService } from './edge-api.service';
import { AuthFacade } from '../../core/auth/facades/auth.facade';
import { API_CONFIG } from '../../core/api/api.config';
import { EDGE_DEMO_FIXTURE } from './edge-fixtures.generated';
import { EdgeManifest, EdgeCreateTest } from './edge.models';
describe('Edge API remains gated until backend confirmation', () => {
  let api: EdgeApiService, http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthFacade, useValue: { token: () => null } },
        {
          provide: API_CONFIG,
          useValue: {
            restBaseUrl: 'http://localhost:3000/api/v1',
            wsUrl: 'ws://localhost:3000/ws',
          },
        },
      ],
    });
    api = TestBed.inject(EdgeApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('does not send registration or execution requests without compatibility', async () => {
    await expect(api.register({} as never, null)).rejects.toThrow();
    await expect(api.dispatch({} as never, null)).rejects.toThrow();
    http.expectNone((req) => req.method === 'POST');
  });
  it('probes the proposed path but does not turn a 404 into success', async () => {
    const promise = api.probe();
    http
      .expectOne('http://localhost:3000/api/v1/edge/integration')
      .flush('Not implemented', { status: 404, statusText: 'Not Found' });
    await expect(promise).rejects.toBeTruthy();
  });
  it('requires the exact version, not just a successful HTTP response', async () => {
    const promise = api.probe();
    http
      .expectOne('http://localhost:3000/api/v1/edge/integration')
      .flush({ ...EDGE_DEMO_FIXTURE.manifest, contractVersion: 'other' });
    await expect(promise).rejects.toThrow();
  });
  it('sends create and dispatch as separate operations with partial-failure context', async () => {
    const manifest = JSON.parse(JSON.stringify(EDGE_DEMO_FIXTURE.manifest)) as EdgeManifest;
    const promise = api.dispatch(
      { sourceNodeId: 'edge-01', parameters: { durationMs: 5000 } } as EdgeCreateTest,
      manifest,
    );
    http
      .expectOne('http://localhost:3000/api/v1/test-cases')
      .flush({ contractVersion: manifest.contractVersion, testId: 'test-01' });
    await Promise.resolve();
    await Promise.resolve();
    http
      .expectOne('http://localhost:3000/api/v1/test-cases/test-01/execute')
      .flush({ message: 'Pending' }, { status: 503, statusText: 'Unavailable' });
    await expect(promise).rejects.toThrow('test-01');
  });
});
