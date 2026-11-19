# Contratos de consumo NG-Edge — propuesta de frontend

**Estado: DRAFT. No aprobado por Backend ni Firmware.** Versión utilizada: **1.0.0-draft.1**.

Esta carpeta describe los datos que las interfaces web y Android están preparadas para consumir. No contiene una implementación del servidor, publicación MQTT, migraciones ni un agente de sonda. Sus rutas nuevas son propuestas que deben acordarse con el equipo de backend.

## 1. Archivos y versión

Los schemas usan JSON Schema 2020-12 y están en **ng-edge/v1/**:

| Archivo | Documento que describe |
| --- | --- |
| registration.schema.json | Registro extendido de ESP32 u Orange Pi. |
| heartbeat.schema.json | Ejemplo de señal compatible con el formato anterior; versión y secuencia son opcionales. |
| manifest.schema.json | Compatibilidad y políticas que habilitan los nuevos controles de cliente. |
| create-test.schema.json | Caso Edge con parámetros y expectativa explícita. |
| command.schema.json | Ejemplo de comando que el backend construiría para la sonda; el frontend no lo publica. |
| execution.schema.json | Snapshot de seguimiento, resultado y referencias de evidencias. |
| evidence.schema.json | Metadatos de PCAP. |
| event.schema.json | Sobre WebSocket con snapshot completo. |

Cada documento tiene un ejemplo válido y otro incompatible en **ng-edge/v1/examples/**. **demo.json** contiene el manifiesto, tres nodos y diez escenarios usados en ambas aplicaciones. **example-empty.pcap** es un encabezado vacío de 24 bytes, sin paquetes.

No se debe retirar el sufijo draft ni atribuir aprobación formal a esta versión sin acuerdo de los responsables. Si se modifica un campo obligatorio, estado, política o ruta, deben actualizarse schemas, fixtures, adaptadores y pruebas de ambos clientes juntos.

## 2. Qué está confirmado y qué es propuesta

Del repositorio actual y de las historias se conservan el prefijo **/api/v1**, el registro **POST nodes/register**, los campos nodeId, firmwareVersion, ipAddress y logicalSegment, las rutas de casos existentes y el canal WebSocket **/ws**.

El topic confirmado por las historias es **netguard/nodes/{nodeId}/heartbeat**. El ejemplo legacy utilizado no incluye versión ni secuencia: contiene nodeId, status y timestamp. Esto no certifica por sí solo el payload de todos los firmwares físicos.

Las extensiones deviceType, agentVersion, capabilities, el manifiesto de integración, el historial Edge, el formato de snapshot y la ruta de descarga PCAP son propuestas del consumidor. El servidor actual no se supone compatible con ellas. Su ausencia mantiene bloqueados los controles nuevos.

## 3. Puerta de compatibilidad

El botón **Comprobar compatibilidad** solicita:

~~~http
GET /api/v1/edge/integration
Authorization: Bearer <sesión del operador>
~~~

La respuesta debe coincidir con **manifest.schema.json** y tener enabled verdadero y contractVersion exactamente 1.0.0-draft.1. Los clientes validan los datos críticos antes de conservarla.

El manifiesto contiene:

- **authorizedSegments:** segmentos utilizables por la sesión.
- **vectors:** funciones efectivamente habilitadas en ese servidor.
- **targets:** destinos con targetId, etiqueta, IPv4, lista de puertos, vectores permitidos y maxDurationMs.
- **pcapDownload:** disponibilidad de consulta de archivos.
- **maxEvidenceBytes:** límite de bytes; los clientes nunca exceden 10 MiB.

No es una pantalla para editar políticas del servidor. La demostración tiene su propio manifiesto local. La aplicación no sustituye un manifiesto real fallido por el ejemplo.

## 4. Registro y compatibilidad ESP32

La extensión de registro preserva los nombres existentes y agrega:

~~~json
{
  "contractVersion": "1.0.0-draft.1",
  "nodeId": "edge-demo-01",
  "firmwareVersion": "1.0.0",
  "ipAddress": "192.168.10.10",
  "logicalSegment": "LAB",
  "deviceType": "ORANGE_PI",
  "agentVersion": "0.1.0-demo",
  "capabilities": ["TCP_CONNECT", "DNS_CHECK"]
}
~~~

POST nodes/register queda preparado para esta extensión, pero no se envía hasta confirmar el contrato. Backend debe ampliar su validación de campos y mantener el upsert y el formato anterior para ESP32.

Las respuestas de inventario anteriores pueden usar snake_case o camelCase; el cliente las normaliza. Si faltan capacidades nuevas, quedan vacías. Un tipo desconocido no recibe capacidades utilizables. No se necesita cambiar el catálogo heredado CONNECTIVITY/RECONNAISSANCE/HID para explorar la sección Edge.

El JWT del operador autentica la consulta o acción de la aplicación. No demuestra autenticación fuerte del hardware. El endpoint de aprovisionamiento actual, sus restricciones de red, certificados de sonda y autorización del segmento deben revisarse con los responsables sin romper ESP32.

## 5. Preparación y despacho reutilizando casos

El primer paso propuesto reutiliza **POST /api/v1/test-cases** con el cuerpo de **create-test.schema.json**:

~~~json
{
  "contractVersion": "1.0.0-draft.1",
  "auditId": "audit-edge-01",
  "sourceNodeId": "edge-demo-01",
  "targetId": "lab-web",
  "vector": "TCP_CONNECT",
  "protocol": "TCP",
  "parameters": {"ports": [80], "durationMs": 5000},
  "expectation": {"access": "ALLOWED"}
}
~~~

La respuesta de creación esperada por el adaptador es:

~~~json
{"contractVersion": "1.0.0-draft.1", "testId": "test-edge-01"}
~~~

Luego:

~~~http
POST /api/v1/test-cases/test-edge-01/execute
Content-Type: application/json

{"nodeId": "edge-demo-01", "timeoutMs": 5000}
~~~

El despacho devuelve un snapshot válido de execution.schema.json, normalmente SENT y sin evaluación todavía. sourceNodeId pertenece al caso; nodeId identifica la sonda de la ejecución. testId es el ID de prueba del contrato propuesto; la respuesta legacy con solo id no se asume equivalente de manera silenciosa.

Backend debe resolver targetIp, autorizar nuevamente la sesión, verificar disponibilidad y capabilities, reservar la ejecución y generar commandId/executionId. También debe definir idempotencia, issuedAt, expiresAt y la publicación MQTT. El frontend no genera identificadores de comandos reales ni fechas de caducidad autoritativas.

Si falla el segundo paso, los clientes informan que el caso fue creado y que no se confirmó el despacho. No se realiza una repetición automática que pueda duplicar una orden.

## 6. Parámetros y expectativas

| Vector | Parámetros del formulario | Expectativa |
| --- | --- | --- |
| TCP_CONNECT | Un puerto y duración. | access: ALLOWED, BLOCKED o UNREACHABLE. |
| TCP_PORT_CHECK | Un puerto y duración. | access. |
| LIMITED_RECON | Hasta 32 puertos únicos y duración. | access; las observaciones se conservan por puerto. |
| DNS_CHECK | Un puerto, duración, dnsServer y query. | rcode y answers explícitos. |
| TLS_CHECK | Un puerto, duración y hostname. | certificateVerified y minTlsVersion. |
| PCAP | Puerto autorizado y duración en esta propuesta. | Objeto vacío; política de captura a resolver por servidor y agente. |

Se contemplan consultas DNS con respuestas IPv4. Se permiten NOERROR, NXDOMAIN, SERVFAIL y REFUSED como expectativas de formulario. TLS permite mínimo TLSv1.2 o TLSv1.3. Esta propuesta no expone comandos shell, scripts, interfaces de captura libres ni filtros BPF arbitrarios.

Los límites absolutos del cliente son puertos 1–65535, duración 1000–60000 ms y hasta 32 puertos para reconocimiento, siempre restringidos por el manifiesto. No reemplazan los controles del backend.

## 7. Snapshot, resultado y evento

Los identificadores obligatorios son **executionId, commandId, auditId, testId y nodeId**, junto con contractVersion, vector, status, sequence, occurredAt, verdict, expectation, observations y evidence.

sequence es creciente por ejecución. El servidor debe acordar y conservar esa garantía entre consultas y eventos. occurredAt usa fecha con zona. SENT, RECEIVED y RUNNING llevan verdict nulo. COMPLETED lleva PASS o FAIL; ERROR lleva ERROR.

El evento propuesto sobre el WebSocket existente es:

~~~json
{
  "event": "edge.execution.updated",
  "data": {
    "...": "snapshot completo conforme a execution.schema.json"
  }
}
~~~

El objeto abreviado anterior es ilustrativo: no es un ejemplo validable. El evento completo y validable está en **examples/event.valid.json**. Los snapshots completos están en **examples/execution.valid.json** y en los escenarios de **demo.json**.

Se preparó **GET /api/v1/edge/executions** para recuperar una lista de snapshots. No se impusieron parámetros de paginación o filtros que el backend todavía no haya acordado. Los clientes filtran la lista y mantienen una ventana de hasta 200 registros en memoria.

La deduplicación de vista usa executionId y sequence. No permite mezclar correlación, hacer retroceder un estado o cambiar una evaluación terminal. Se permite enriquecer una ejecución terminal con nueva evidencia usando una secuencia mayor, el mismo estado y la misma evaluación.

No se afirma que estos eventos ya estén conectados a PostgreSQL. Esa coherencia y el contrato de SSE, si llegara a utilizarse, pertenecen al equipo de backend.

## 8. Observaciones técnicas

TCP y reconocimiento conservan port, diagnostic, durationMs, firewallCorroborated y detail por intento. Los diagnósticos propuestos son CONNECTED, RST, TIMEOUT, NO_ROUTE, EXECUTION_ERROR y BLOCKED_CORROBORATED.

DNS conserva server, query, rcode, answers, durationMs y error opcional. TLS conserva hostname, version, certificateVerified y error; se admiten valores nulos cuando no hubo negociación.

La evaluación no se calcula en los clientes. Un RST o timeout no se convierte en bloqueo corroborado. NXDOMAIN y un certificado inválido se muestran junto a la expectativa correspondiente.

## 9. Evidencias PCAP

El metadato incluye evidenceId, executionId, nodeId, sha256, sizeBytes, mediaType, createdAt y status. Los estados son PENDING, VERIFIED y REJECTED. El hash es hexadecimal SHA-256 de 64 caracteres y el tipo de esta propuesta es application/vnd.tcpdump.pcap.

Ruta de descarga preparada:

~~~http
GET /api/v1/edge/evidence/{evidenceId}/content
Authorization: Bearer <sesión del operador>
~~~

Se esperan bytes del archivo, no JSON ni una redirección a otra URL. El cliente no acepta una dirección de descarga arbitraria del resultado. Debe poder verificar tamaño, cabecera inicial y hash antes del guardado.

**No se implementó carga de PCAP en el frontend.** La historia describe carga desde sondas hacia backend, con identidad, ejecución, hash, tamaño, idempotencia y almacenamiento protegido. Su endpoint HTTPS y credenciales deben ser acordados entre esos equipos. La interfaz de operador consulta metadatos y guarda archivos autorizados.

## 10. Topics y QoS para revisión

| Mensaje | Topic | Estado de definición | QoS/retención para acordar |
| --- | --- | --- | --- |
| Heartbeat | netguard/nodes/{nodeId}/heartbeat | Topic confirmado por las historias; comprobar payload de cada agente. | QoS 1 propuesto; no asumir que representa todos los firmwares. |
| Comando | netguard/nodes/{nodeId}/command | Se conserva el nombre usado en el código de referencia; necesita aprobación para Edge. | QoS 1 propuesto, retain false; descartar órdenes caducadas. |
| Resultado | netguard/nodes/{nodeId}/telemetry | Nombre del código de referencia; semántica Edge pendiente. | QoS 1 propuesto; deduplicación por ejecución/evento a definir en backend. |
| PCAP binario | HTTPS | No transportar el archivo como JSON de telemetría. | Autenticación, hash e idempotencia pendientes. |

Ninguna aplicación de operador se conecta directamente a EMQX. Los permisos sugeridos para revisar son: una sonda solo publica su heartbeat/telemetría y recibe sus comandos; backend publica comandos y consume las señales autorizadas. No se modificaron ACL, certificados ni configuración de EMQX.

## 11. Pruebas y sincronización

Dentro de contracts:

~~~powershell
npm ci
npm test
npm run sync
~~~

Los tests validan los ocho documentos, sus ejemplos incompatibles, los diez resultados de demostración, campos condicionados por vector, límites, versión y archivo PCAP. Comparan además los fixtures y bytes copiados a los dos clientes.

sync copia los ejemplos a **frontend/public/edge-demo/** y **frontend/Android-Final/app/src/main/assets/edge-demo/** y genera **edge-fixtures.generated.ts** para pruebas web. No genera código de servidor ni modifica backend o firmware.

Las dependencias Ajv y ajv-formats pertenecen al verificador de contratos; no se agregaron al bundle de la aplicación web. La validación en cada cliente comprueba los campos críticos antes de habilitar operaciones o incorporar resultados.

Para el alcance funcional, estado de las historias y tareas pendientes consulta [la documentación de frontend](../docs/ng-edge/README.md).
