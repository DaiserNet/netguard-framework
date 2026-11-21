import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { API_CONFIG } from '../../../core/api/api.config';
import { InfrastructureApiService, infrastructureCidr } from './infrastructure-api.service';
const draft = {
  localId: 'local',
  name: 'LAB',
  alias: 'DNS local',
  type: 'Servidor' as const,
  idAccion: 'REGISTER_INFRA',
  config: {
    host: 'dns',
    dirIp: '10.0.1.53',
    mask: '255.255.255.0',
    gateway: '10.0.1.1',
    extra: true,
  },
};
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
describe('Registro de infraestructura en topologia real', () => {
  let api: InfrastructureApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_CONFIG, useValue: { restBaseUrl: '/api/v1' } },
      ],
    });
    api = TestBed.inject(InfrastructureApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('calcula el CIDR a partir de una direccion host', () => {
    expect(infrastructureCidr('10.0.1.53', '255.255.255.0')).toBe('10.0.1.0/24');
    expect(infrastructureCidr('10.0.1.53', '255.255.252.0')).toBe('10.0.0.0/22');
  });
  it('crea segmento y activo excluyendo campos que el backend no admite', async () => {
    const task = api.publish(draft);
    http.expectOne('/api/v1/topology/segments').flush([]);
    await settle();
    const segment = http.expectOne('/api/v1/topology/segments');
    expect(segment.request.body).toEqual({ id: 'LAB', name: 'LAB', cidr: '10.0.1.0/24' });
    segment.flush({ id: 'LAB', name: 'LAB' });
    await settle();
    http.expectOne('/api/v1/topology/assets').flush([]);
    await settle();
    const asset = http.expectOne('/api/v1/topology/assets');
    expect(asset.request.body).toEqual({
      id: 'dns',
      name: 'DNS local',
      type: 'Servidor',
      ip: '10.0.1.53',
      segmentId: 'LAB',
    });
    asset.flush(asset.request.body);
    await expect(task).resolves.toEqual({ assetId: 'dns', segmentId: 'LAB' });
  });
  it('reconcilia un reintento ya guardado sin duplicar registros', async () => {
    const task = api.publish(draft);
    http.expectOne('/api/v1/topology/segments').flush([{ id: 'lab-id', name: 'LAB' }]);
    await settle();
    http
      .expectOne('/api/v1/topology/assets')
      .flush([
        { id: 'dns', name: 'DNS local', type: 'Servidor', ip: '10.0.1.53', segmentId: 'lab-id' },
      ]);
    await expect(task).resolves.toEqual({ assetId: 'dns', segmentId: 'lab-id' });
    http.expectNone((r) => r.method === 'POST');
  });
  it('rechaza conflictos sin sobrescribir otro activo', async () => {
    const task = api.publish(draft);
    http.expectOne('/api/v1/topology/segments').flush([{ id: 'LAB', name: 'LAB' }]);
    await settle();
    http
      .expectOne('/api/v1/topology/assets')
      .flush([{ id: 'dns', name: 'Otro', ip: '10.0.1.99', type: 'Host', segmentId: 'LAB' }]);
    await expect(task).rejects.toThrow('otros datos');
    http.expectNone((r) => r.method === 'POST');
  });
});
