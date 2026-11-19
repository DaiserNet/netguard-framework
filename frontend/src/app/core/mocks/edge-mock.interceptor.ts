import { HttpInterceptorFn, HttpRequest, HttpResponse } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { EdgeCreateTest, EdgeRegistration } from '../../features/edge/edge.models';
import {
  edgeMockStore,
  isEdgeMockEnabled,
  MOCK_EDGE_MANIFEST,
  MOCK_TOPOLOGY_RESPONSE,
} from './edge-mock.data';

function buildMockResponse(req: HttpRequest<unknown>): Observable<HttpResponse<unknown>> | null {
  const url = req.url;
  const method = req.method.toUpperCase();

  // 1. Auth login stub
  if (method === 'POST' && url.endsWith('/auth/login')) {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const username =
      typeof body['username'] === 'string' && body['username'] ? body['username'] : 'op-netguard';
    return of(
      new HttpResponse({
        status: 200,
        body: {
          accessToken: 'mock-jwt-token-ng-edge-dev',
          user: {
            id: 'usr-edge-01',
            username,
            role: 'AUDITOR',
          },
        },
      })
    );
  }

  // 2. NG-EDGE Manifest Probe: GET /api/v1/edge/integration
  if (method === 'GET' && url.includes('/edge/integration')) {
    return of(new HttpResponse({ status: 200, body: MOCK_EDGE_MANIFEST }));
  }

  // 3. NG-EDGE Executions History: GET /api/v1/edge/executions
  if (method === 'GET' && url.includes('/edge/executions')) {
    return of(new HttpResponse({ status: 200, body: edgeMockStore.getExecutions() }));
  }

  // 4. Nodes Inventory: GET /api/v1/nodes & GET /api/v1/nodes/:id
  if (method === 'GET' && /\/nodes(\/[^/?]+)?(\?.*)?$/.test(url)) {
    const match = url.match(/\/nodes\/([^/?]+)/);
    const dtos = edgeMockStore.getNodeDtos();
    if (match) {
      const nodeId = decodeURIComponent(match[1]);
      const found = dtos.find((n) => n['nodeId'] === nodeId) ?? dtos[0];
      return of(new HttpResponse({ status: 200, body: found }));
    }
    return of(new HttpResponse({ status: 200, body: dtos }));
  }

  // 5. Node Registration: POST /api/v1/nodes/register
  if (method === 'POST' && url.endsWith('/nodes/register')) {
    const created = edgeMockStore.registerNode(req.body as EdgeRegistration);
    return of(new HttpResponse({ status: 201, body: created }));
  }

  // 6. Topology Map: GET /api/v1/topology
  if (method === 'GET' && url.endsWith('/topology')) {
    return of(new HttpResponse({ status: 200, body: MOCK_TOPOLOGY_RESPONSE }));
  }

  // 7. Create Test Case: POST /api/v1/test-cases
  if (method === 'POST' && url.endsWith('/test-cases')) {
    const body = req.body as EdgeCreateTest & Record<string, unknown>;
    if (body && body['contractVersion']) {
      return of(new HttpResponse({ status: 201, body: edgeMockStore.createTest(body) }));
    }
    return of(
      new HttpResponse({
        status: 201,
        body: {
          id: `tc-${Date.now().toString(36)}`,
          audit_id: body?.['auditId'] ?? 'audit-edge-users-01',
          source_node_id: body?.['sourceNodeId'] ?? 'orangepi-zero3-01',
          target_id: body?.['targetId'] ?? 'srv-web-dmz',
          protocol: body?.['protocol'] ?? 'TCP',
          port: body?.['port'] ?? 443,
          vector: body?.['vector'] ?? 'CONNECTIVITY',
          expected_result: body?.['expectedResult'] ?? 'ALLOWED',
          created_at: new Date().toISOString(),
        },
      })
    );
  }

  // 8. Execute Test Case: POST /api/v1/test-cases/:id/execute
  if (method === 'POST' && /\/test-cases\/[^/]+\/execute$/.test(url)) {
    const match = url.match(/\/test-cases\/([^/]+)\/execute$/);
    const testId = match ? decodeURIComponent(match[1]) : 'tc-mock-01';
    const body = (req.body ?? {}) as Record<string, unknown>;
    const nodeId = typeof body['nodeId'] === 'string' ? body['nodeId'] : 'orangepi-zero3-01';
    const execution = edgeMockStore.executeTest(testId, nodeId);
    return of(new HttpResponse({ status: 200, body: execution }));
  }

  // 9. Get Test Cases: GET /api/v1/test-cases
  if (method === 'GET' && url.includes('/test-cases')) {
    return of(
      new HttpResponse({
        status: 200,
        body: [
          {
            id: 'tc-opi-001',
            audit_id: 'audit-edge-users-01',
            source_node_id: 'orangepi-zero3-01',
            target_id: 'srv-web-dmz',
            protocol: 'TCP',
            port: 443,
            vector: 'CONNECTIVITY',
            expected_result: 'ALLOWED',
            created_at: '2026-11-18T23:45:00.000Z',
          },
          {
            id: 'tc-opi-002',
            audit_id: 'audit-edge-users-01',
            source_node_id: 'orangepi-zero3-01',
            target_id: 'srv-web-dmz',
            protocol: 'TCP',
            port: 8080,
            vector: 'CONNECTIVITY',
            expected_result: 'BLOCKED',
            created_at: '2026-11-18T23:46:00.000Z',
          },
        ],
      })
    );
  }

  // 10. Audits List & Detail: GET /api/v1/audits
  if (method === 'GET' && url.includes('/audits')) {
    if (/\/audits\/[^/?]+$/.test(url)) {
      return of(
        new HttpResponse({
          status: 200,
          body: {
            id: 'audit-edge-users-01',
            nodeId: 'orangepi-zero3-01',
            executedAt: '2026-11-18T23:55:00.000Z',
            totalTests: 6,
            summary: { pass: 4, fail: 2, error: 0 },
            findings: [
              {
                id: 'find-01',
                testCaseId: 'tc-opi-tcp-02',
                targetId: 'srv-web-dmz',
                protocol: 'TCP',
                port: 8080,
                exposedPorts: [8080],
                serviceBanner: 'HTTP/1.1 200 OK (Admin Console)',
                severity: 'HIGH',
                verdict: 'FAIL',
                recommendation: 'Restringir el puerto 8080 en el firewall entre USERS y DMZ.',
              },
            ],
          },
        })
      );
    }
    return of(
      new HttpResponse({
        status: 200,
        body: {
          items: [
            {
              id: 'audit-edge-users-01',
              nodeId: 'orangepi-zero3-01',
              executedAt: '2026-11-18T23:55:00.000Z',
              totalTests: 6,
              summary: { pass: 4, fail: 2, error: 0 },
            },
          ],
          total: 1,
          page: 1,
          pageSize: 10,
        },
      })
    );
  }

  return null;
}

/**
 * Interceptor de desarrollo para simular respuestas del Backend NG-EDGE.
 * - Desactivado por defecto (`EDGE_MOCK_ENABLED_DEFAULT = false`).
 * - Responde únicamente cuando `isEdgeMockEnabled()` es `true` explícitamente
 *   (por ejemplo: `localStorage.setItem('netguard_edge_mock', 'true')`).
 * - No intercepta errores 0 ni 404 cuando está desactivado para no ocultar fallos reales del Backend.
 */
export const edgeMockInterceptor: HttpInterceptorFn = (req, next) => {
  if (isEdgeMockEnabled()) {
    const mocked = buildMockResponse(req);
    if (mocked) {
      return mocked;
    }
  }

  return next(req);
};
