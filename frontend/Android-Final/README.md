# Android-Final — integración con el backend actual

Actualización: 20 de noviembre de 2026. Aplicación Android 1.1, versionCode 2, Android 10/API 29 o posterior.

## Entrega y recuperación del proyecto

Esta carpeta vuelve a contener un proyecto Android Studio compilable. Las fuentes no estaban en el árbol de trabajo, pero sí en Git: se recuperaron 150 archivos de aplicación/configuración del commit `a205050`, conservando los archivos que ya existían. Después se adaptó el cliente al backend actualizado.

La recuperación excluyó el backend copiado dentro de esta carpeta, scripts para arrancarlo y reportes anteriores. No se modificaron el backend principal, firmware, contratos compartidos ni `NetGuard-ADR`.

- APK actualizado: `entrega/NetGuard-Android-1.1.apk`.
- APK anterior conservado: `entrega/pre-integracion-20261120.apk`.
- Fuente de compilación: `app/build/outputs/apk/debug/app-debug.apk`.
- Pruebas y evidencias: `verification/`.

El APK está firmado con la clave de depuración y sirve para instalación y pruebas de laboratorio. Una publicación en tienda requiere la firma de distribución del proyecto. El APK no contiene un servidor, PostgreSQL, EMQX ni claves MQTT.

## Cómo conectar la app

1. Instalar el APK y abrir Configurar servidor en la pantalla de acceso.
2. En el emulador estándar, usar `http://10.0.2.2:3000`. Esa dirección representa el equipo anfitrión desde Android.
3. En un teléfono físico, usar la IP o el dominio del servidor accesible desde su red, por ejemplo `http://192.168.1.50:3000`. El teléfono y el servidor deben poder comunicarse y el puerto debe estar publicado.
4. Usar Probar conexión para consultar `/api/v1/health`, guardar la dirección e iniciar sesión con un operador del backend.
5. Abrir NG-Edge, actualizar el inventario y elegir una sonda ACTIVE, un activo registrado y un vector compatible.

La dirección admite HTTP o HTTPS y puede incluir `/api/v1/`. `ServerAddress` normaliza la ruta y deriva automáticamente `ws://.../ws` o `wss://.../ws`. Cambiar de servidor cierra la sesión y desconecta el WebSocket para que el token anterior no se envíe al nuevo servidor. La prueba de conexión no envía las credenciales guardadas.

Se conserva HTTP para el laboratorio y la configuración de certificados del proyecto. HTTPS requiere un certificado aceptado por Android; no se agregó un verificador que acepte cualquier certificado.

## Cambios funcionales

### Acceso e inventario

El login admite `access_token` y `accessToken`, así como `expiresIn` numérico o textual. El interceptor no adjunta el token a la petición de login ni trata un 401 de login como el vencimiento de otra sesión. Las peticiones protegidas conservan Bearer; un 401 de la sesión actual cierra esa sesión y su WebSocket. No se siguen redirecciones HTTP que puedan desviar una petición autenticada.

`Esp32Node` reconoce `nodeType` y su alias anterior `deviceType`, además de `architecture` y capacidades. Orange Pi deja de identificarse por omisión como ESP32. Se conservan los campos camelCase/snake_case ya admitidos para versiones, IP, segmento y actividad.

`TestVector` reconoce también los vectores extendidos y TLS_AUDIT, evitando perderlos al deserializar casos del backend. El formulario clásico solo ofrece CONNECTIVITY y RECONNAISSANCE en sesión real; HID permanece como ejemplo local y no se ofrece como despacho físico disponible.

### Registro de sondas

Se utiliza `POST /api/v1/nodes/register`. El formulario de registro genera únicamente estos campos del DTO actual:

```json
{
  "nodeId": "edge-01",
  "nodeType": "ORANGE_PI",
  "firmwareVersion": "1.0.0",
  "ipAddress": "192.168.10.10",
  "logicalSegment": "LAB",
  "architecture": "arm64",
  "capabilities": ["TCP_CONNECT", "DNS_CHECK", "TLS_CHECK", "PCAP"]
}
```

Arquitectura y capacidades son opcionales; sin capacidades explícitas, el servidor aplica sus valores predeterminados. El campo antes denominado versión de agente ahora solicita arquitectura, que es un dato admitido por el backend. No se envían `agentVersion`, `deviceType` o `contractVersion` al servidor.

Se validan identidad de 3–50 caracteres alfanuméricos/guion/guion bajo, IPv4, versión, segmento y longitudes. Se rechazan los segmentos externos conocidos. El mismo nodeId actualiza el registro según el upsert del backend. Esto no sustituye los heartbeats ni autentica físicamente al dispositivo; el backend conserva su política de autorregistro.

### NG-Edge usa las rutas definitivas

Se eliminaron del servicio activo `/edge/integration`, `/edge/executions` y `/edge/evidence/.../content`, que no existen en este backend.

La app obtiene nodos y topología reales. Sus destinos seleccionables proceden de nodos ASSET del grafo; los borradores locales no se presentan como destinos registrados. El backend conserva la autoridad sobre contención y permisos.

La propiedad interna `manifest` del ViewModel se conserva para reutilizar la pantalla, pero en modo real contiene datos locales de presentación derivados de `/topology`; no representa una aprobación remota ni un contrato provisional recibido del servidor. La constante del contrato real es `LiveEdgeContracts.VERSION = 1.0.0`.

| Vector | Compatibilidad y parámetros |
| --- | --- |
| TCP_CONNECT | ESP32/ORANGE_PI con TCP_CONNECT o CONNECTIVITY; un puerto |
| TCP_PORT_CHECK | ORANGE_PI con TCP_PORT_CHECK; lista de hasta 64 puertos |
| LIMITED_RECON | ESP32/ORANGE_PI con LIMITED_RECON o RECONNAISSANCE; hasta 64 puertos |
| DNS_CHECK | ORANGE_PI con DNS_CHECK; dominio y tipo A, AAAA, CNAME, TXT, MX o PTR |
| TLS_CHECK | ORANGE_PI con TLS_CHECK o TLS_AUDIT; puerto, hostname/SNI y verificación de certificado |
| PCAP | ORANGE_PI con PCAP; duración, máximo de paquetes, interfaz, filtro BPF y snaplen |

Los límites locales siguen el servidor: puertos 1–65535, timeout mínimo 100 ms y máximos conservadores de 15000/30000/60000 ms por vector, captura 1–60 segundos, 1–1000 paquetes y snaplen 64–65535. Se omiten campos de otros vectores.

Antes de crear o despachar, la app vuelve a consultar el nodo. Una sonda no activa o sin la capacidad necesaria no recibe una orden desde este flujo. La disponibilidad real utiliza el estado del servidor, sin deducir una autorización del reloj del teléfono.

Los controles de RCODE esperado, respuestas DNS esperadas y versión TLS mínima del prototipo solo se muestran en demostración. El backend actual evalúa `expectedResult` como ALLOWED, BLOCKED o UNREACHABLE; la pantalla real utiliza esa expectativa y no envía reglas arbitrarias. La casilla TLS real envía `verifyCertificate`.

### Crear un caso y ejecutar una prueba

Se realizan dos peticiones:

1. `POST /test-cases` con `auditId`, `sourceNodeId`, `targetId`, `vector`, `protocol`, puerto cuando corresponde y `expectedResult`.
2. `POST /test-cases/{id}/execute` con `nodeId`, vector explícito, timeout y parámetros del vector.

El ID de creación se lee de `id`, no de un supuesto `testId`. La respuesta de despacho se correlaciona por `executionId`, `testCaseId` y `nodeId`.

El vector se conserva explícitamente porque la persistencia del backend puede normalizar DNS_CHECK/PCAP como CONNECTIVITY y LIMITED_RECON como RECONNAISSANCE. Deducir la orden solo del caso guardado podría ejecutar otra operación.

Si ya se creó el caso, un reintento con el mismo cuerpo y parámetros reutiliza su ID durante la vida del ViewModel, incluida la recreación de pantalla. No se reintenta automáticamente un despacho. Una respuesta perdida no demuestra que el servidor no haya aceptado la orden: revisar el historial antes de reenviarla. Cambiar parámetros puede crear otro caso.

### Seguimiento y resultados

La app consulta `GET /audits/history?limit=50`, y recupera el detalle seleccionado con `/audits/executions/{executionId}`. Actualiza cada cinco segundos y al recibir eventos normalizados. La lista de presentación conserva hasta 200 registros consultados durante esa vista.

Se reconocen `execution.status.changed`, `audit.evaluated` y `evidence.stored`, además de mantener compatibilidad con los eventos antiguos del cliente. El flujo real consulta el estado persistido y no exige un campo `sequence` que el backend actual no emite.

`LiveEdgeContracts.execution` adapta IDs reales, estado, evaluación, expectativa, observaciones por puerto, DNS, TLS, diagnóstico, nota forense y PCAP. No genera IDs o veredictos para completar respuestas. Una ejecución sin evaluación permanece sin evaluar. El número de secuencia se muestra únicamente en demostración.

Las respuestas de una selección anterior no sustituyen el detalle de una ejecución recién seleccionada. Las llamadas se cancelan al cerrar el ViewModel; también se retiran sus listeners y temporizadores.

El detalle de auditoría obtiene su auditId de `campaign.auditId` cuando corresponde. La consulta anterior `/audits/{auditId}/evidence` se sustituyó por `/audits/history?limit=200&auditId=...`: muestra ejecuciones y datos de evidencia que realmente entrega el backend. La campaña conserva su lista `cases` y `latestExecution`.

### Evidencias PCAP

Se utiliza la ruta autenticada `/evidence/pcap/{id}/download`, con el ID de la referencia asociada a la ejecución. Antes de ofrecer el guardado se comprueban:

1. Estado VERIFIED.
2. Tipo de contenido PCAP.
3. Tamaño exactamente igual al metadato, mínimo 24 bytes y máximo 5 MiB.
4. Cabecera PCAP/PCAPNG reconocida.
5. SHA-256 calculado igual al metadato.

La lectura está acotada para no aceptar una descarga mayor al límite. Si hay discrepancia, no se guarda el archivo. Después de verificar se abre el selector de documentos de Android para que el usuario elija destino. No se pide acceso general a todos los archivos.

La app no publica MQTT, no captura paquetes por sí misma y no contiene la lógica de evaluación del servidor. El dispositivo auditor sigue generando y enviando las evidencias.

### Infraestructura y demostración

Se conserva el flujo existente de infraestructura con `/topology/segments`, `/topology/assets` y `/topology/edges`, incluido cálculo de CIDR a partir de IP y máscara. El backend almacena segmentos y activos; los campos adicionales del JSON no se envían como propiedades desconocidas a esos DTO. Se puede copiar el JSON del formulario antes de registrar para conservar la configuración adicional.

La demostración se mantiene separada: sus ejemplos, reglas de expectativa y secuencias provienen de `assets/edge-demo`. `EdgeContracts` continúa validando esos ejemplos; `LiveEdgeContracts` construye las peticiones reales. Un PASS de demostración no equivale a una prueba ejecutada en una sonda.

## Compilar y abrir el proyecto

Abrir esta carpeta en Android Studio. La configuración recuperada utiliza Gradle 9.4.1, Android Gradle Plugin 9.2.1, JDK 21 para Gradle y SDK 35; el código Java utiliza compatibilidad 17. `local.properties` contiene la ruta local del SDK y no se versiona.

```powershell
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug :app:lintDebug
```

La compilación genera el APK debug. La carpeta `entrega` contiene la copia de instalación con nombre estable. `.gitignore` excluye resultados, cachés, APK de entrega y el backend copiado para no incorporar dependencias o secretos del servidor al proyecto móvil.

## Verificación

Se aprobaron **63 pruebas unitarias**, la compilación y Android Lint sin errores. Lint conserva avisos de recursos/interfaz, principalmente textos literales y accesibilidad del proyecto recuperado; no se presentan como errores de compilación.

También se aprobaron **tres pruebas instrumentadas de pantallas**: navegación, validación de acceso, formulario de infraestructura, persistencia/recreación y escenarios Edge. El emulador necesitó un arranque en frío porque su estado guardado mostraba un diálogo de System UI; después del reinicio las tres pruebas pasaron. Las capturas se conservaron en `verification/screenshots/` y el resumen en `verification/RESULTADOS.json`.

`LiveEdgeIntegrationTest` comprueba Retrofit/Gson contra respuestas HTTP controladas: rutas reales, registro sin campos ajenos, conservación del vector, validación de límites, compatibilidad, historial, PCAP y eventos normalizados. Los tests anteriores conservan las regresiones de demostración y formularios.

`LiveBackendFlowTest` se ejecutó en un emulador Android API 35 usando el cliente y ViewModel reales, backend NestJS, PostgreSQL y EMQX con TLS. Los seis vectores completaron el ciclo HTTP → MQTT → RECEIVED/RUNNING → telemetría → COMPLETED/PASS. Android descargó el PCAP, verificó SHA-256 y lo guardó en el almacenamiento privado de la prueba.

La sonda fue simulada y la captura era un PCAP mínimo de 24 bytes. Esto valida contratos y transporte, pero no demuestra ejecución de firmware/agente en ESP32/Orange Pi físicos. Esa prueba requiere hardware conectado.

### Variante de pruebas aislada

El tipo de compilación `qa` usa `com.example.frontend.qa`, separado de `com.example.frontend`, para preservar los datos de la app principal. Se selecciona con `-PnetguardTestBuildType=qa`:

```powershell
.\gradlew.bat :app:assembleQa :app:assembleQaAndroidTest -PnetguardTestBuildType=qa
```

El test real es optativo: necesita `runLiveBackendTests=true`, URL, ID de sonda y contraseña del operador temporal. Está diseñado para una base de laboratorio y exige la variante QA. No debe ejecutarse contra producción.

`verification/probe-simulator.cjs` es una herramienta de QA externa al APK. Exige `NETGUARD_TEST_LAB=1`, credenciales temporales y certificados; se ejecuta con las dependencias de la imagen bootstrap-tools del backend. Se usaron los scripts smoke existentes para crear una base y broker temporales con secretos fuera del checkout. Las migraciones se aplicaron a esa base aislada.

## Archivos principales modificados

- `data/edge/LiveEdgeContracts.java`: DTO real, capacidades, límites y adaptación de resultados.
- `data/edge/EdgeApiService.java`: rutas Retrofit actuales.
- `ui/edge/EdgeViewModel.java`: carga, consulta, despacho, correlación, reintentos y descarga.
- `ui/edge/EdgeFragment.java` y `res/layout/fragment_edge.xml`: controles actuales, PCAP y separación de expectativas de demostración.
- `data/api/ApiClient.java`: tratamiento de login en el interceptor.
- `data/api/BackendContracts.java`: progreso/evaluación normalizados.
- `data/api/NetGuardApiService.java`: consulta de ejecuciones/evidencias existente.
- `data/model/Esp32Node.java`, `TestVector.java`, `AuditDetail.java`: modelos compatibles.
- `app/build.gradle.kts`: versión 1.1 y variante QA.
- Tests `.java` nuevos/actualizados: contratos, transporte y ejecución real en emulador.

No se requiere implementar ni ejecutar el backend dentro de Android. Se necesita el servidor externo y, para auditorías físicas, sondas disponibles con sus capacidades y canales MQTT configurados por sus responsables.
