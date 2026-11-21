# Integración del frontend con el backend actualizado

Fecha: 20 de noviembre de 2026. Contrato de comandos del backend: 1.0.0.

## Alcance y estado

La web Angular utiliza las rutas del backend actual. Los cambios de aplicación están dentro de `frontend/`. No se cambian controladores, servicios, migraciones, configuración del backend, contratos compartidos ni firmware.

Android también quedó actualizado en [Android-Final](Android-Final/README.md). Se recuperaron sus fuentes desde Git y se adaptó el cliente al backend actual. El APK 1.1 se encuentra en `Android-Final/entrega/NetGuard-Android-1.1.apk`; se conservó el APK anterior y no se modificó `NetGuard-ADR`. La guía móvil contiene los cambios, configuración y pruebas realizadas.

En lenguaje natural: la web puede registrar infraestructura y sondas, ordenar pruebas, recuperar resultados y descargar capturas. Las pruebas se ejecutan en las sondas; el navegador envía órdenes al servidor y presenta sus resultados.

## Conexiones y sesión

`core/api/api.config.ts` utiliza `/api/v1` y `/ws` del mismo origen de la página. Con HTTPS utiliza `wss:`. Así, al abrir la web desde otro equipo, las peticiones no se dirigen al localhost de ese equipo.

En desarrollo, `angular.json` carga `proxy.conf.json`: `/api/**` se reenvía a `http://127.0.0.1:3000` y `/ws` a `ws://127.0.0.1:3000`. Para otro backend, cambiar ambos destinos y reiniciar Angular. No se necesitan cambios en CORS para este esquema del mismo origen.

En producción se conserva Nginx: `/api/` y `/ws` se reenvían al servicio `backend:3000`. Si el servidor tiene otra dirección, configurar ese proxy. No se incorporan credenciales al código compilado.

El login normaliza `access_token` como `accessToken`, admite `expiresIn` numérico o textual, como `8h`, y rechaza respuestas sin token. El interceptor adjunta Bearer únicamente a las rutas de la API configurada, excluye login y conserva el cierre de sesión ante un 401 de una ruta protegida. No adjunta el token a servicios ajenos.

El WebSocket no se abre en modo demostración ni sin sesión. Se evita que el cierre de un socket anterior borre una conexión nueva. Se mantienen los eventos normalizados `node.status.changed`, `execution.status.changed`, `evidence.stored` y `audit.evaluated`. El servidor actual emite un feed global: los mensajes heredados `realtime.subscribe` no constituyen autorización ni filtrado del servidor.

## Inventario ESP32 y Orange Pi

El adaptador acepta los campos camelCase actuales y los nombres snake_case anteriores. Conserva `nodeType`, `capabilities` y `architecture`, además de IP, segmento, versión, estado y actividad. Las tarjetas muestran tipo y capacidades y la navegación utiliza Sondas.

Los eventos conservan actividad y capacidades del servidor. El frontend no genera heartbeats ni convierte por su cuenta un nodo desconectado en ACTIVE. El registro utiliza las capacidades predeterminadas que asigna el backend al tipo de sonda; el autorregistro real del dispositivo puede declarar sus capacidades específicas.

## Vista Auditoría Edge

Ruta protegida `/edge`, accesible desde la navegación principal. Incluye inventario, registro/upsert de sondas, selección de activos registrados, formularios por vector, despacho, seguimiento, resultados, últimas 50 ejecuciones y descarga PCAP.

La vista consulta el estado persistido cada cinco segundos mientras está abierta y hay una ejecución seleccionada. Una respuesta tardía de una selección anterior no reemplaza la ejecución actual. Los fallos temporales se muestran y la consulta vuelve a intentarse.

Los vectores y alias de `edge-policy.ts` siguen el catálogo del backend actual. No se inventa una API dinámica: `/test-cases/catalog` devuelve plantillas de auditoría, no una matriz de capacidades.

| Vector | Sondas admitidas por esta vista | Parámetros particulares |
| --- | --- | --- |
| TCP_CONNECT | ESP32 u ORANGE_PI con TCP_CONNECT o CONNECTIVITY | `port` |
| TCP_PORT_CHECK | ORANGE_PI con TCP_PORT_CHECK | `ports` |
| LIMITED_RECON | ESP32 u ORANGE_PI con LIMITED_RECON o RECONNAISSANCE | `ports` |
| DNS_CHECK | ORANGE_PI con DNS_CHECK | `domain`, `recordType` |
| TLS_CHECK | ORANGE_PI con TLS_CHECK o TLS_AUDIT | `port`, `tlsHostname`, `verifyCertificate` |
| PCAP | ORANGE_PI con PCAP | `durationSeconds`, `maxPackets`, `pcapFilter`, `interface`, `snaplen` |

Todos envían `nodeId`, `vector` y `timeoutMs`. Se omiten los campos de otros vectores. La sonda debe estar ACTIVE y declarar la capacidad; se vuelve a consultar inmediatamente antes del despacho. El servidor conserva la decisión final sobre disponibilidad, capacidades, parámetros y contención del destino.

Límites locales: puertos 1–65535; listas de hasta 64 puertos; timeout mínimo 100 ms y máximos conservadores de 15000, 30000 o 60000 ms según vector; PCAP de 1–60 segundos, 1–1000 paquetes y snaplen 64–65535. DNS admite A, AAAA, CNAME, TXT, MX y PTR. Dominio y SNI admiten hasta 253 caracteres y se validan antes de enviar.

El formulario clásico conserva CONNECTIVITY y RECONNAISSANCE. HID deja de ofrecerse como opción ejecutable porque el catálogo actual de despacho físico no lo admite. Para DNS, TLS y PCAP se indica usar Auditoría Edge.

### Creación y despacho son dos operaciones

El backend normaliza algunos vectores al crear un caso: DNS_CHECK y PCAP pueden almacenarse como CONNECTIVITY y LIMITED_RECON como RECONNAISSANCE. Por eso se conserva el vector elegido y se envía explícitamente al ejecutar.

Ejemplo de creación:

```json
{
  "auditId": "audit-lab",
  "sourceNodeId": "edge-01",
  "targetId": "dns-lab",
  "protocol": "DNS",
  "port": 53,
  "vector": "DNS_CHECK",
  "expectedResult": "ALLOWED"
}
```

Ese cuerpo se envía a `POST /api/v1/test-cases`. Con el `id` devuelto se llama a `POST /api/v1/test-cases/{id}/execute`:

```json
{
  "nodeId": "edge-01",
  "vector": "DNS_CHECK",
  "timeoutMs": 3000,
  "domain": "netguard.lab",
  "recordType": "A"
}
```

No se envían propiedades de propuestas anteriores como `deviceType`, `agentVersion`, `contractVersion` ni expectativas arbitrarias al crear un caso. La validación estricta de NestJS rechaza propiedades ajenas al DTO.

La respuesta al despacho identifica la ejecución; no representa una evaluación aprobada. PASS, FAIL o ERROR proceden del servidor tras procesar la telemetría.

Si falla el despacho después de crear el caso, se conserva su ID durante la sesión de esta vista. Un reintento con los mismos datos reutiliza el caso. No se reenvían órdenes automáticamente. Cada despacho puede crear otra ejecución: si se pierde la respuesta de red, consultar el historial antes de reenviar para evitar repetir una orden que pudo haberse aceptado.

## Historial real

`GET /audits` devuelve un arreglo de campañas. Se adapta al modelo de la tabla y se pagina localmente, conservando el total recuperado.

El detalle actual contiene `campaign`, `cases` y `latestExecution`. Se conservan los IDs reales y las ejecuciones pendientes o RUNNING. Se eliminó la construcción de identificadores y evidencias ficticios del adaptador anterior. La ausencia de telemetría permanece como ausencia de datos.

El detalle de campaña muestra la última ejecución de cada caso. Auditoría Edge permite consultar ejecuciones individuales. Los contadores del detalle corresponden a las últimas ejecuciones mostradas, no a todo el historial de la campaña.

Se conservan diagnóstico, nota forense, observaciones por puerto, detalles DNS/TLS y referencias PCAP cuando el servidor los entrega.

## Descarga PCAP

La descarga usa Bearer y `/evidence/pcap/{id}/download`, construida con el ID; no navega a una URL arbitraria de un evento. Antes de guardar verifica:

1. Estado VERIFIED.
2. Tamaño igual al metadato, mínimo 24 bytes y máximo 5242880 bytes, equivalentes a 5 MiB.
3. Cabecera PCAP/PCAPNG admitida por el servidor.
4. SHA-256 de los bytes igual al metadato de la evidencia.

El nombre de archivo se sanea. Si una verificación falla, no se inicia el guardado. Web Crypto requiere HTTPS o un origen local confiable, como localhost. Una instalación HTTP en una IP de red necesitará HTTPS para esta descarga verificada.

El navegador no solicita claves ni certificados MQTT. El backend mantiene la comunicación con las sondas. La carga de PCAP pertenece al flujo de la sonda/servidor; la interfaz de operador implementa consulta y descarga.

## Infraestructuras: del borrador al servidor

Topología conserva borradores y exportación JSON. El nuevo botón Registrar en servidor utiliza las rutas de segmentos y activos disponibles.

| Campo local | Traducción al servidor |
| --- | --- |
| Nombre de infraestructura | ID/nombre del segmento nuevo, o segmento existente con el mismo nombre o ID |
| IP y máscara | CIDR calculado para un segmento nuevo |
| `config.host` | ID del activo |
| Alias | Nombre del activo |
| Tipo | Tipo del activo |
| `config.dirIp` | IP del activo |
| Gateway, acción, máscara original y propiedades adicionales | Permanecen en la copia local |

Primero se consultan segmentos y se reutiliza o crea el segmento correspondiente. Después se consultan activos y se crea el host. Se respeta el límite de 100 caracteres del servidor para IDs/nombres.

Un reintento comprueba si el activo ya existe con los mismos datos. Si coincide, enlaza el borrador; si hay conflicto, muestra un error sin sobrescribirlo. Si se creó un segmento pero falló el activo, el segmento puede quedar registrado: un reintento lo reutiliza. No se borran recursos del servidor para simular una transacción entre peticiones.

Al terminar se guardan `serverAssetId` y `serverSegmentId` y se actualiza la topología. La mezcla local omite ese borrador para no dibujar un segundo host. Retirar la copia local no elimina el activo del servidor. El modo demostración deshabilita la publicación.

Se eliminó la indicación provisional de `/register/infra`, que no existe en este backend.

## Rutas utilizadas

Prefijo HTTP `/api/v1`.

| Método | Ruta | Uso |
| --- | --- | --- |
| POST | `/auth/login` | JWT del operador |
| GET | `/nodes`, `/nodes/{nodeId}` | Inventario y comprobación previa |
| POST | `/nodes/register` | Alta/upsert de sondas |
| GET | `/topology` | Grafo y activos seleccionables |
| GET/POST | `/topology/segments` | Reutilizar o crear segmento |
| GET/POST | `/topology/assets` | Reconciliar o crear activo |
| POST | `/test-cases` | Crear caso |
| POST | `/test-cases/{id}/execute` | Despachar con vector explícito |
| GET | `/audits` | Campañas filtradas |
| GET | `/audits/{auditId}` | Último resultado de cada caso |
| GET | `/audits/history?limit=50` | Últimas ejecuciones |
| GET | `/audits/executions/{executionId}` | Estado, telemetría y PCAP |
| GET | `/evidence/pcap/{id}/download` | Binario autenticado |
| WS | `/ws` | Eventos normalizados |

`nodes/register` conserva el autorregistro sin JWT del backend. Ese registro no autentica físicamente al dispositivo. La vista de operador permanece protegida por el guard de sesión.

## Arranque y uso

Con el backend configurado y disponible en el puerto 3000:

```powershell
cd frontend
npm ci
npm start
```

Abrir la dirección que imprime Angular. Para producción: `npm run build` y servir `dist/NetGuard-ESP.Client/browser` con el proxy HTTP/WebSocket correspondiente; Dockerfile y Nginx existentes proporcionan ese esquema.

Flujo recomendado:

1. Iniciar sesión con un operador real.
2. Registrar infraestructura desde Topología o usar activos ya registrados.
3. Actualizar Auditoría Edge. El dispositivo debe estar ACTIVE por sus heartbeats y declarar capacidades compatibles.
4. Elegir vector, origen, activo, parámetros y resultado esperado.
5. Enviar y consultar progreso, diagnóstico y evaluación.
6. Para PCAP, esperar la carga y verificar/descargar desde HTTPS o localhost.
7. Consultar campaña en Historial y ejecuciones individuales desde Auditoría Edge.

Errores: 401 indica sesión inválida; 409, conflicto o sonda no disponible; 422, parámetros, capacidades o contención rechazados; 503 puede indicar MQTT no disponible. Se presenta el mensaje del servidor. Un estado de red 0 no demuestra que la orden no haya llegado: revisar el historial antes de reenviar.

## Validación y límites de la entrega

Se incluyen pruebas de adaptadores reales, forma del DTO, conservación de vector, reintento sin duplicar caso, nodo inactivo, respuestas tardías, límites, integridad PCAP y publicación/reconciliación de infraestructura.

Resultado final: **238 pruebas aprobadas en 49 archivos**, análisis de código aprobado y compilación de producción aprobada. También se comprobó HTTP y WebSocket a través del proxy de Angular. La compilación conserva un aviso previo de presupuesto CSS del Dashboard (5,46 kB frente a 4 kB); no bloquea la generación. Las pruebas existentes de topología emiten el aviso de canvas de jsdom, sin fallar.

La comparación SHA-256 de los 210 archivos versionados de backend, firmware y contratos protegidos desde el inicio no detectó cambios.

Se comprobó la integración en contenedores temporales con PostgreSQL, EMQX con TLS y backend construido desde las fuentes sin modificarlas. Los seis vectores recorrieron la política real del frontend, REST, MQTT, estados RECEIVED/RUNNING, telemetría, evaluación PASS persistida y WebSocket. También se verificaron carga y descarga de una captura de laboratorio, su SHA-256, historial y detalle.

La sonda fue simulada y la captura mínima. Esto valida contratos y transporte; la ejecución en hardware físico requiere comprobar ESP32/Orange Pi conectados.

La revisión visual no se completó: la herramienta detuvo el control porque no pudo verificar con suficiente confianza la URL del navegador. No se presenta como una comprobación visual aprobada.

### Comprobador de integración

`scripts/check-backend-integration.cjs` crea datos de laboratorio. Exige `NETGUARD_TEST_LAB=1`; no ejecutarlo en producción. Carga la política TypeScript real de `edge-policy.ts` para formar órdenes. Requiere Node con fetch, FormData, Blob y WebSocket, además de `mqtt` y `typescript`. La imagen bootstrap-tools utilizada ya contiene esas dependencias: no se añadió MQTT al bundle web.

Variables: `NETGUARD_TEST_API` (por defecto `http://backend:3000/api/v1`), `NETGUARD_TEST_CERT_DIR`, `NETGUARD_SMOKE_OPERATOR_PASSWORD` del operador temporal `smoke-bootstrap`, `MQTT_URL`, `MQTT_TEST_NODE_ID` y `MQTT_TEST_PASSWORD`. Certificados: `ca.crt`, `test-node.crt`, `test-node.key`.

Se utilizaron los scripts smoke existentes para un proyecto Docker separado, con secretos fuera del checkout y volúmenes exclusivos. Las migraciones se aplicaron a la base temporal. No se guardan secretos, tokens ni certificados en cambios versionados o documentación.

## Mantenimiento

- `core/api/api.config.ts`, `proxy.conf.json`, `angular.json`: conexiones y proxy.
- `core/auth/data-access/auth-api.service.ts`, `core/auth/interceptors/auth.interceptor.ts`: sesión y Bearer.
- `core/realtime/websocket.service.ts`: ciclo de conexión.
- `features/nodes`: tipos, adaptador e inventario.
- `features/edge/edge-policy.ts`: capacidades, límites y comandos.
- `features/edge/edge-api.service.ts`: rutas HTTP y verificación PCAP.
- `features/edge/edge-page.component.*`: operación y seguimiento.
- `features/audits/data-access/audits-api.service.ts`: campañas y detalle real.
- `features/topology/infrastructure/infrastructure-api.service.ts`: publicación de segmentos/activos.
- `features/topology/infrastructure/infrastructure.store.ts`: datos locales y enlaces publicados.
- Archivos `.spec.ts`: regresiones de contratos y flujos.

La implementación móvil y su validación se documentan en [Android-Final/README.md](Android-Final/README.md): 63 pruebas unitarias, tres pruebas de pantallas y una prueba Android contra el backend real con los seis vectores y descarga PCAP verificada. Las sondas físicas requieren su propia validación de hardware.
