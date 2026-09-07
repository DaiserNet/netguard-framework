# HU-016 — Consultar historial de auditorías

Solo Backend/API. Reutiliza la agrupación `TestCase.auditId` de HU-013, las evaluaciones persistidas de HU-014 y el módulo `audits`. No añade una entidad Audit ni recalcula resultados.

## API

- `GET /api/v1/audits`: listado paginado, `Cache-Control: no-store`.
- `GET /api/v1/audits/:auditId`: mismo endpoint, caso de uso, puerto y repositorio de HU-013; conserva compatibilidad con sus campos anteriores y respuesta 404.

Parámetros opcionales:

| Parámetro | Contrato |
| --- | --- |
| `from`, `to` | UTC ISO 8601 con `Z`, segundos obligatorios y hasta 3 decimales; límites inclusivos sobre la primera fecha de creación de los casos de la auditoría. Fechas imposibles, zona local y `from > to` devuelven 400. |
| `nodeId` | Identificador del nodo origen declarado en al menos un caso de la auditoría; misma validación de identificadores de HU-007. |
| `evaluation` | `PASS`, `FAIL` o `ERROR` persistido en al menos una ejecución. |
| `page` | Entero 1–1000000; predeterminado 1. |
| `pageSize` | Entero 1–100; predeterminado 20. |

Filtros AND **a nivel de auditoría**: el nodo y la evaluación pueden pertenecer a diferentes casos/ejecuciones de esa auditoría. Los filtros seleccionan auditorías; los resúmenes siempre incluyen todos sus casos y ejecuciones. Sin evaluación persistida, una ejecución cuenta en `executionCount`, pero no en PASS/FAIL/ERROR. No se interpreta `ExecutionStatus.ERROR` como una evaluación no persistida.

Respuesta: `{ items, total, page, pageSize }`. Cada elemento contiene `auditId`, `createdAt`, `nodeIds` distintos y ordenados, `testCaseCount`, `executionCount`, `results: { PASS, FAIL, ERROR }`. Orden fijo `createdAt DESC, auditId ASC`; páginas sin filas conservan `total`. Se incluyen auditorías con casos aún sin ejecutar, en coherencia con HU-013. No se inventan `completedAt` ni estado global: el modelo actual no los conserva. `createdAt` es la fecha mínima de los casos, calculada antes de filtrar.

Ejemplo: `GET /api/v1/audits?from=2026-09-01T00:00:00Z&to=2026-09-06T23:59:59.999Z&nodeId=ESP32-01&evaluation=FAIL&page=1&pageSize=20`.

El detalle mantiene casos, ejecuciones y evidencia ordenados cronológicamente por `GetAuditByIdUseCase`. Añade por ejecución `sourceNodeId`, `targetId`, `expectedResult`, `observedResult`, `durationMs` y `updatedAt`. Observado/duración se obtienen exclusivamente de la evidencia señalada por `evaluationTelemetryId`; sin esa referencia son `null`. Origen/destino/esperado usan ese snapshot cuando existe y, en ausencia, el caso asociado. Todas las observaciones y sus duraciones siguen disponibles en `evidence`; no se selecciona arbitrariamente el evento más reciente. `evaluation` y `evaluatedAt` siguen siendo los valores persistidos de HU-014.

## Persistencia y arquitectura

`ListAuditHistoryUseCase` valida y delega a `AuditHistoryRepository`, sin Prisma/Nest. DTO HTTP separado del query de aplicación; controller delgado y errores 400/500 controlados, sin detalles privados en logs/respuestas.

El adapter usa **una consulta SQL parametrizada mediante Prisma `$queryRaw`**. La agrupación por `auditId` no tiene entidad/relación Audit en Prisma: SQL permite filtrar la fecha mínima, paginar, contar y resumir en una sola sentencia y snapshot consistente, sin materializar todos los grupos ni sus ejecuciones en memoria de Node. Los CTE seleccionan la página antes de resumir. Ninguna consulta del listado toca JSONB, telemetría ni evidencia; no hay N+1. El detalle reutiliza el include anidado existente de HU-013, donde sí corresponde cargar la evidencia técnica.

Único índice nuevo: `idx_test_executions_evaluation_case (evaluation, test_case_id)`. Se reutilizan los índices existentes de `TestCase.auditId`, `TestCase.sourceNodeId`, `TestExecution.testCaseId`, `TestExecution.nodeId/status`, telemetría por ejecución y evidencia por auditoría/fecha. Un índice simple de fecha no evita calcular el mínimo por auditoría, por lo que no se añade. La migración solo crea el índice; no modifica datos, entidades de dominio ni reglas de evaluación.

La paginación por offset es consistente dentro de una respuesta; las inserciones concurrentes pueden desplazar resultados entre peticiones de páginas distintas. No se introduce un cursor ni un snapshot persistente nuevo.

## Verificación

- `npm run prisma:validate`
- `npm run prisma:generate`
- `npm run prisma:migrate:deploy`
- `npm run lint`
- `npm test`
- `npm run build`
- `node scripts/verify-audit-history.cjs`

Las nuevas suites Jest usan mocks del puerto y Prisma: filtros individuales y combinados, fechas inválidas, límites y metadata, orden, proyección SQL parametrizada, error de repositorio, respuestas HTTP, whitelist y detalle/evidencia seleccionada. Las suites de HU-013 mantienen sus pruebas de 404, consistencia y orden cronológico.

El script de integración reutiliza `pg`, Prisma, Nest y `.env` existentes. Crea un esquema temporal aislado, aplica las migraciones y utiliza cuatro auditorías, dos nodos, múltiples casos, PASS/FAIL/ERROR y pendientes. Comprueba filtros AND, rangos inclusivos, empate de fecha, paginación, conteos completos, lectura en transacción READ ONLY, conteo acotado de consultas, REST 200/400/404 y comparación íntegra de los datos antes/después. Elimina únicamente su propio esquema temporal. No necesita MQTT ni introduce infraestructura o dependencias.

## Alcance

Cubre listado, trazabilidad del detalle, filtros y lectura sin sobrescritura de HU-016. HU-018 (autenticación/autorización), exportaciones PDF/CSV, analítica, métricas avanzadas, replay/WebSocket y frontend quedan fuera.
