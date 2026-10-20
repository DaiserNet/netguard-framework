# HU-006 — Topología lógica (Backend/API)

La API es la fuente de verdad del escenario **declarado**. No descubre redes, infiere rutas ni evalúa disponibilidad de activos. No incluye Frontend ni HU-016.

## Modelo y decisiones

- `NetworkSegment`: `id`, `name` único, `cidr` y `type` opcionales. El ID debe coincidir exactamente con `Esp32Node.logicalSegment` para asociar nodos existentes. No se utiliza el nombre, la IP ni una coincidencia CIDR para inferir pertenencia.
- `NetworkAsset`: `id` estable (compatible con `targetId`), `name`, `type`, `ip` opcional y FK `segmentId`. Nombre único dentro del segmento.
- `TopologyEdge`: UUID, relación dirigida y un extremo de cada tipo `SEGMENT`, `ASSET` o `ESP32`. La API recibe `{kind,id}`; Prisma usa tres FKs opcionales por extremo. CHECK SQL exige exactamente una, prohíbe autoenlaces y un índice único impide repetir extremos y relación, incluso con escrituras concurrentes. Las FKs usan `ON DELETE RESTRICT`.
- La migración es aditiva: no modifica datos de ESP32, casos, ejecuciones ni evidencias. CIDR se valida en el dominio y se guarda como texto, porque el conector Prisma no admite el tipo PostgreSQL CIDR.
- No se añaden metadatos sin uso, historial, descubrimiento, dependencias ni otro canal WebSocket.

## Endpoints

Prefijo existente: `/api/v1`.

| Método | Ruta | Uso |
|---|---|---|
| GET | `/topology` | Composición completa; 200 y `Cache-Control: no-store` |
| POST | `/topology/segments` | Alta de segmento; 201 |
| POST | `/topology/assets` | Alta de activo en segmento existente; 201 |
| POST | `/topology/edges` | Alta de relación configurada; 201 |

No hay un seed/configurador previo; estas tres altas permiten cargar el laboratorio sin CRUD genérico. IDs y nombres requieren texto no vacío, sin espacios externos y longitud máxima 100; tipos y relación, 50. No se cambia la política HTTP de acceso existente del laboratorio.

Ejemplos de cuerpos POST, en orden:

```json
{"id":"LAB-A","name":"Laboratorio A","cidr":"192.0.2.0/24","type":"LAB"}
```

```json
{"id":"TARGET-01","name":"Servidor de pruebas","type":"SERVER","ip":"192.0.2.2","segmentId":"LAB-A"}
```

Después de registrar `ESP32-01` con `logical_segment: "LAB-A"` mediante HU-003:

```json
{"source":{"kind":"ESP32","id":"ESP32-01"},"target":{"kind":"ASSET","id":"TARGET-01"},"relation":"AUDITS"}
```

Los errores de datos son 400, las referencias inexistentes 404, duplicados 409 y fallos de persistencia 500 con mensaje genérico. Las validaciones también se ejecutan en el caso de uso. Las FKs protegen referencias ante concurrencia.

## Contrato de consulta neutral

```json
{
  "nodes": [
    {"id":"SEGMENT:LAB-A","resourceId":"LAB-A","kind":"SEGMENT","label":"Laboratorio A","type":"LAB","segmentId":"SEGMENT:LAB-A","status":null,"cidr":"192.0.2.0/24"},
    {"id":"ASSET:TARGET-01","resourceId":"TARGET-01","kind":"ASSET","label":"Servidor de pruebas","type":"SERVER","segmentId":"SEGMENT:LAB-A","status":null,"ip":"192.0.2.2"},
    {"id":"ESP32:ESP32-01","resourceId":"ESP32-01","kind":"ESP32","label":"ESP32-01","type":"ESP32","segmentId":"SEGMENT:LAB-A","logicalSegment":"LAB-A","status":"ACTIVE","ip":"192.0.2.1"}
  ],
  "edges": [
    {"id":"<uuid>","source":"ESP32:ESP32-01","target":"ASSET:TARGET-01","relation":"AUDITS"}
  ]
}
```

`id` se forma con el tipo y el ID original completo; es estable y evita colisiones entre tipos. `resourceId` conserva el valor de negocio. `segmentId` referencia el ID de topología del segmento; para un segmento referencia a sí mismo. Los enlaces usan los mismos IDs que `nodes`. No se generan enlaces de pertenencia o conectividad automáticamente: la pertenencia se expresa en `segmentId` y solo se devuelven enlaces configurados.

Los ESP32 se consultan mediante `NODE_ACTIVITY_REPOSITORY` de HU-005, sin entidad duplicada. Se devuelve el estado persistido `ACTIVE`, `INACTIVE`, `EXECUTING` o `ERROR`. Un registro antiguo sin estado devuelve `null`, como dato desconocido, siguiendo la respuesta de registro HU-003 que no fabrica un estado ausente. Aunque el listado antiguo de nodos usa un fallback `ACTIVE`, esta consulta evita atribuir disponibilidad no registrada. Segmentos y activos tienen `status: null`: no hay monitorización de su estado en este MVP.

Un ESP32 con segmento aún no declarado se incluye con `segmentId: null` y conserva `logicalSegment`; crear un segmento con ese ID resuelve la asociación en la próxima consulta. No se cambia ni se restringe el registro HU-003. HU-015 sigue siendo el canal existente para cambios de estado; el consumidor correlaciona el `nodeId` del evento con `resourceId` de tipo ESP32.

## Correlación con auditorías

- `sourceNodeId`/`nodeId` → `resourceId` de tipo `ESP32` → su `segmentId`.
- `targetId` de un activo/segmento declarado → `resourceId` del tipo correspondiente, o directamente `id` si se configuró el destino con el ID cualificado.
- Para escenarios nuevos se recomienda usar `ASSET:<id>` o `SEGMENT:<id>` como `targetId` cuando pueda haber IDs originales iguales entre tipos. No se adivina el tipo de un destino histórico ambiguo ni se reescriben evidencias.
- Los destinos libres aceptados por el stub preexistente de HU-007 que no estén declarados permanecen sin resolver. Para resolverlos se registra el recurso con el ID original. No se sustituye ese stub ni se cambia el comportamiento de pruebas anteriores dentro de HU-006.
- La asociación de origen es la configuración **actual**; el historial de topología no pertenece a esta historia.

## Validación

```text
npm run prisma:validate
npm run prisma:generate
npm run prisma:migrate:deploy
npm run lint
npm test
npm run build
node scripts/verify-topology.cjs
```

Las unitarias Jest usan mocks de segmentos, activos, enlaces y el repositorio de nodos, sin PostgreSQL. Cubren composición, cuatro estados, estado ausente, segmento no declarado, pertenencia, IDs de auditorías, separación por tipo, configuración, referencias, duplicados, formato, traducción Prisma y errores HTTP.

La integración reutiliza el patrón existente: esquema PostgreSQL desechable con todas las migraciones, adaptadores reales y servidor Nest temporal en loopback. Comprueba 2 segmentos, 2 activos, 1 ESP32 y 2 enlaces; consulta HTTP, cambio de estado HU-005, IDs de auditoría, FKs, CHECK, duplicados concurrentes y errores controlados. Solo elimina el esquema generado por la propia prueba.

## Alcance de aceptación

1. La respuesta ofrece los segmentos, activos declarados y nodos ESP32 necesarios para el dashboard.
2. Cada elemento tiene identificador/nombre, tipo, segmento y estado conocido o `null`; los ESP32 reutilizan HU-005.
3. Solo se exponen relaciones configuradas y verificadas.
4. Los IDs permiten correlacionar origen, segmento y destino declarado desde auditorías existentes; las referencias históricas sin configuración no se inventan.

La visualización corresponde al repositorio Frontend. HU-016 y posteriores no se implementan aquí; sus requisitos deberán abordarse por separado, sin ampliar esta API a un NMS.
