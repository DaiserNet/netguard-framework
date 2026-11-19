# NG-Edge: frontend web y Android

Fecha: **16 de noviembre de 2026**. Contrato de cliente: **1.0.0-draft.1**.

## 1. Alcance y resultado

Se prepararon las aplicaciones web y Android para trabajar con Orange Pi junto con ESP32. La sección **NG-Edge** permite consultar el inventario, preparar registros y pruebas, seguir ejecuciones, examinar observaciones TCP/DNS/TLS y consultar evidencias PCAP.

Este trabajo es **exclusivamente de frontend**. No se implementaron endpoints, consumidores MQTT, evaluadores del servidor, tablas, migraciones, almacenamiento remoto ni firmware. Tampoco se iniciaron servicios del backend para verificar esta entrega. Se conservaron las carpetas backend, firmware, frontend/Android-Final/backend y la copia anterior frontend/NetGuard-ADR.

Las historias adjuntas están redactadas para backend. Aquí se cubre su lado de cliente y se prepara la conexión. Los criterios que requieren PostgreSQL, hardware, recepción MQTT, autenticación de sondas o aprobación conjunta de Backend y Firmware siguen pendientes de sus responsables.

Se separan dos recorridos:

- **Demostración local:** no necesita backend; equipos, políticas y resultados son ejemplos identificados en pantalla. Ningún comando llega a una sonda.
- **Sesión real:** puede consultar el inventario existente. Las operaciones Edge nuevas se habilitan solo cuando el servidor confirma el contrato exacto. Un 404, un error de red o una versión distinta mantienen bloqueadas las operaciones; no se convierten en resultados simulados.

## 2. Cómo abrir las aplicaciones

### Web

Dentro de frontend:

~~~powershell
npm ci
npm start
~~~

Abre **http://localhost:4200**, pulsa **Explorar demostración local →** y después **NG-Edge**. La ruta es **/edge** y conserva el guard de autenticación existente. La demostración no concede una sesión real.

Para publicar, ejecuta **npm run build**. En desarrollo se conserva la API http://localhost:3000/api/v1. En producción se utiliza /api/v1 en el mismo origen y /ws, con wss si la página usa HTTPS. La función resolveApiConfig implementa esta distinción, que ya estaba descrita por pruebas existentes. No se cambió Nginx.

### Android

El proyecto está en **frontend/Android-Final**. Ábrelo en Android Studio o instala el APK NG-Edge de esta entrega. Se conservan Android 10 o posterior, SDK de compilación 35 y Java 21 para Gradle.

En el acceso pulsa **Explorar demostración local** y abre **NG-Edge**, la séptima sección de la barra horizontal. Las seis secciones anteriores conservan sus posiciones y flujos.

La dirección del servidor sigue configurándose desde **Configurar servidor**. El emulador estándar usa http://10.0.2.2:3000; un teléfono necesita una dirección alcanzable en su red. Configurar la dirección no demuestra compatibilidad Edge: esa comprobación se realiza después.

Los scripts y la copia del backend de la entrega anterior permanecen intactos. No son necesarios para explorar esta demostración y no forman parte de los cambios de esta fecha.

## 3. Recorrido de la pantalla

La cabecera indica **DEMOSTRACIÓN LOCAL**, **BACKEND PENDIENTE** o **CONTRATO COMPATIBLE**. Los mensajes distinguen progreso, error y confirmación del servidor.

El orden del recorrido es inventario, registro, preparación de prueba y seguimiento con detalle. En escritorio los resultados se distribuyen en dos columnas; en pantallas estrechas pasan a una. La tabla de puertos tiene desplazamiento interno, sin ensanchar toda la página. Android ofrece controles nativos en un recorrido vertical.

La revisión visual corrigió contraste y desbordamientos. Las capturas están en [capturas](capturas/).

## 4. Inventario heterogéneo

Se muestran identidad, tipo de dispositivo, IPv4, segmento, firmware, versión de agente, capacidades y última señal. Se puede filtrar por tipo y buscar por identidad, dirección o segmento. La búsqueda también filtra el historial por auditoría, nodo, vector e identificador de ejecución.

Se reconocen los campos anteriores node_id, firmware_version, logical_segment y last_activity_at, además de sus formas camelCase. La IP puede llegar como ip o ipAddress. El inventario general también ganó compatibilidad con DTO camelCase y campos opcionales de agente y capacidades.

Un registro antiguo sin tipo se conserva como ESP32, pero **no recibe capacidades Edge inventadas**. Una Orange Pi debe declarar ORANGE_PI; no se deduce por su nombre o IP. Un tipo desconocido no gana capacidades utilizables.

La navegación general ahora dice **Sondas**. Los vectores anteriores CONNECTIVITY, RECONNAISSANCE y HID conservan sus flujos; no se sustituyeron por los nuevos.

## 5. Registro preparado

| Campo | Significado y comprobación de cliente |
| --- | --- |
| nodeId | Identidad estable, hasta 50 caracteres; letras, números, punto, guion, guion bajo o dos puntos; comienza por letra o número. |
| deviceType | ESP32 u ORANGE_PI. |
| ipAddress | IPv4 válida; sin octetos mayores de 255 ni formatos ambiguos. |
| logicalSegment | Identificador de hasta 100 caracteres. En sesión compatible debe estar autorizado en el manifiesto. |
| firmwareVersion | Versión no vacía, hasta 50 caracteres. |
| agentVersion | Versión del agente no vacía, hasta 255 caracteres. |
| capabilities | Lista sin repeticiones de vectores reconocidos e implementados en la sonda. |
| contractVersion | Se completa con 1.0.0-draft.1. |

**Exportar registro JSON** guarda el documento sin enviarlo. En demostración, guardar actualiza el nodo por nodeId dentro del inventario temporal, sin duplicarlo. Para sesión real se preparó POST nodes/register, condicionado a la compatibilidad. La persistencia y el upsert reales pertenecen al backend.

El registro actual de hardware sin JWT de operador no se modificó. Preparar o consultar un registro no acredita la identidad física de una sonda. Backend y Firmware deben acordar aprovisionamiento, autorización y controles compensatorios de red del endpoint existente. No se configuraron esas medidas en esta entrega.

## 6. Disponibilidad y heartbeat

El reloj de la vista se actualiza cada segundo. Un nodo ACTIVE con más de 15 segundos desde su última señal se presenta como **SIN SEÑAL RECIENTE** y no puede preparar una nueva prueba. Una fecha inválida o más de cinco segundos en el futuro tampoco se considera reciente. INACTIVE, EXECUTING y ERROR conservan su estado.

La interfaz **no cambia el estado en PostgreSQL**. El backend mantiene la decisión persistida y su comprobación confirmada cada cinco segundos. Los clientes no publican heartbeats.

La demostración permite pausar señales simuladas para observar el vencimiento del umbral. En sesión real se usan fechas del servidor: los relojes deben estar sincronizados. El transporte utiliza UTC con zona; web muestra día/mes/año y hora local.

## 7. Catálogo y capacidades

Los vectores nuevos son TCP_CONNECT, TCP_PORT_CHECK, LIMITED_RECON, DNS_CHECK, TLS_CHECK y PCAP. Su presencia en el catálogo **no significa que un agente o servidor ya los implemente**.

La lista seleccionable es la intersección de capacidades de la sonda, vectores habilitados por el servidor y vectores autorizados para el destino. Un ESP32 sin capacidades nuevas sigue pudiendo usar sus pantallas anteriores, pero no aparece como ejecutor Edge por defecto.

## 8. Preparación de pruebas

Se eligen auditoría, sonda, destino, vector, puertos, duración y expectativa. Los destinos proceden del manifiesto: no hay una entrada para enviar órdenes a una IP arbitraria.

Las comprobaciones previas son:

- Sonda ACTIVE, señal reciente y segmento autorizado.
- ID de auditoría válido de hasta 100 caracteres.
- Puertos enteros de 1 a 65535, únicos y autorizados para el destino.
- Hasta 32 puertos para LIMITED_RECON; un único puerto para los demás vectores en esta propuesta.
- Duración entera entre 1000 y 60000 ms, sin superar el límite del destino.
- Consulta DNS y hostname TLS válidos; el resolver DNS coincide con la IP del destino autorizado.

La primera interfaz DNS contempla expectativas de respuestas IPv4; no ofrece edición de registros AAAA, MX u otros tipos. TLS admite versión mínima 1.2 o 1.3 y expectativa de verificación del certificado. No hay entrada de comandos de sistema, scripts ni filtros PCAP arbitrarios. Los detalles de captura deben resolverse de forma autorizada en agente y servidor.

El flujo real prepara **POST test-cases** y luego **POST test-cases/{testId}/execute**. Si se creó el caso pero no se confirmó el despacho, se informa el testId y el resultado parcial. No se afirma que el caso se haya deshecho ni se repite automáticamente la orden: el operador debe consultar los casos o el historial antes de reintentar.

Las comprobaciones del cliente ayudan a preparar la solicitud. El servidor debe revalidar todos los permisos y parámetros; la interfaz no es una frontera de autorización.

## 9. Seguimiento y correlación

Se muestran SENT, RECEIVED, RUNNING y COMPLETED o ERROR. En sesión real cada estado procede del servidor. Solo la demostración usa temporizadores para reproducir la secuencia.

Se conservan nodeId, auditId, testId, commandId, executionId, vector, secuencia y fecha. La versión debe coincidir. El historial se agrupa por executionId y se ordena por la fecha más reciente.

Se ignoran duplicados, secuencias anteriores o iguales, correlaciones distintas y retrocesos de estado. Una ejecución terminal no puede cambiar de estado o evaluación. Sí puede recibir una actualización terminal posterior con la misma evaluación para incorporar un PCAP cuya verificación termine después.

Se preparó el evento **edge.execution.updated** sobre el WebSocket existente. Con contrato confirmado se consulta además el historial cada cinco segundos para recuperar actualizaciones perdidas. Web pausa esa consulta cuando el documento está oculto. No se añadió SSE: ambos proyectos ya tienen WebSocket.

## 10. Resultados TCP y reconocimiento

Cada puerto conserva diagnóstico, duración, descripción técnica y corroboración independiente reportada por el servidor. Los diagnósticos previstos son CONNECTED, RST, TIMEOUT, NO_ROUTE, EXECUTION_ERROR y BLOCKED_CORROBORATED.

Una conexión exitosa es una observación de accesibilidad. **RST y timeout no prueban por sí solos un bloqueo de firewall**. Se conserva su diagnóstico original y la marca de corroboración, sin sustituirlos por una etiqueta concluyente.

PASS, FAIL y ERROR se muestran como fueron recibidos. No se escribió un motor de evaluación en TypeScript o Java. En demostración son valores de los escenarios compartidos.

## 11. DNS y TLS

DNS conserva servidor, consulta, RCODE, respuestas, duración y error cuando exista. Su expectativa aparece junto a la observación. NXDOMAIN puede ser correcto si el caso esperaba que el nombre no existiera.

TLS conserva hostname, versión negociada, verificación del certificado y error. Un certificado no verificado puede coincidir con la expectativa explícita del caso. Un fallo de conexión no se muestra como una negociación TLS completada.

Los escenarios de demostración tienen expectativas fijas. Al seleccionarlos se actualizan los campos correspondientes y se deshabilita su edición, para no mezclar una evaluación de ejemplo con otra expectativa. En sesión real los campos se editan según el vector.

## 12. PCAP: consulta, integridad y guardado

Por archivo se muestran evidenceId, ejecución, nodo, fecha, bytes, SHA-256 y estado PENDING, VERIFIED o REJECTED. La descarga requiere habilitación del manifiesto y estado VERIFIED.

Se usa una ruta de la API configurada, nunca una URL arbitraria de telemetría. Se verifica application/vnd.tcpdump.pcap, se limita la lectura al tamaño autorizado y a un máximo de 10 MiB, se reconocen los cuatro bytes mágicos iniciales de PCAP/PCAPNG y se calcula SHA-256 **antes de ofrecer el guardado**. Tamaño, hash o tipo incompatibles provocan error.

Web lee la respuesta por streaming y no sigue redirecciones con el token. HTTP 401 invalida la sesión. Android lee y calcula el hash fuera del hilo de interfaz y después abre el selector de documentos. No se agregaron permisos generales de almacenamiento; se utiliza el mecanismo descrito por [Android](https://developer.android.com/training/data-storage/shared/documents-files).

La cabecera y el hash no equivalen a analizar todos los paquetes ni a acreditar la procedencia física. No sustituyen los permisos del servidor. La carga HTTPS desde sondas, la verificación en backend, la idempotencia y el almacenamiento protegido siguen pendientes del equipo correspondiente.

Se incluye un **PCAP vacío de ejemplo de 24 bytes, sin paquetes**. La interfaz y el nombre del archivo lo identifican como EJEMPLO; no se presenta como evidencia de tráfico real.

## 13. Escenarios compartidos

| Escenario | Vector | Presentación esperada |
| --- | --- | --- |
| TCP accesible | TCP_CONNECT | PASS con conexión exitosa. |
| Acceso contrario a política | TCP_PORT_CHECK | FAIL: se esperaba BLOCKED y se observó conexión. |
| Timeout inconcluso | TCP_CONNECT | ERROR sin corroboración de firewall. |
| Bloqueo corroborado | TCP_PORT_CHECK | PASS reportado con corroboración en el ejemplo. |
| Reconocimiento por puerto | LIMITED_RECON | CONNECTED, RST y TIMEOUT por separado. |
| NXDOMAIN esperado | DNS_CHECK | PASS coherente con la expectativa. |
| Respuesta DNS inesperada | DNS_CHECK | FAIL con respuestas distintas. |
| Certificado inválido esperado | TLS_CHECK | PASS con verificación falsa esperada. |
| Fallo técnico TLS | TLS_CHECK | ERROR sin versión ni verificación disponibles. |
| PCAP vacío | PCAP | Metadatos, hash y descarga de muestra. |

El origen es **contracts/ng-edge/v1/demo.json**. El script de sincronización copia los mismos datos a web y Android y genera el fixture de pruebas web. Las pruebas comprueban que no haya desviaciones.

## 14. Arquitectura y conservación del estado

Web separa modelos y validadores, transporte HTTP, store de estado y componente visual. Android separa EdgeContracts, EdgeApiService, EdgeViewModel y EdgeFragment con su layout. El índice de archivos está en [CAMBIOS.md](CAMBIOS.md).

En Android el ViewModel conserva formularios y ejecuciones al girar o recrear la actividad. Los ticks de disponibilidad no restablecen una selección que el operador está realizando. Al destruir el módulo se cancelan llamadas y tareas y se retiran listeners.

Web mantiene un store asociado a la página, limpia temporizadores y suscripciones al salir y conserva hasta 200 ejecuciones en memoria. Android mantiene el mismo límite. Esto no crea una base de datos local ni sustituye el historial del servidor.

Los registros y ejecuciones de demostración son temporales. Los archivos exportados o guardados sí pertenecen al usuario. No se crean operadores ni resultados en PostgreSQL.

## 15. Historias y dependencias

| Historia | Preparado en frontend | Sigue pendiente fuera del frontend |
| --- | --- | --- |
| BE-01 | Schemas de consumo, versión draft, ejemplos, validadores y pruebas. | Aprobación conjunta y contrato, topics y permisos definitivos. |
| BE-02 | Inventario, formulario, exportación y adaptador de registro. | Upsert, persistencia y autorización real del segmento. |
| BE-03 | Última señal, antigüedad, bloqueo preventivo y demostración. | Consumidor MQTT y transición persistida INACTIVE/ACTIVE. |
| BE-04 | Selección por capacidades y política; creación/despacho preparados. | Revalidación, caducidad, commandId y publicación MQTT sin retención. |
| BE-05 | Diagnósticos por puerto, expectativas y evaluación recibida. | Ingesta, evaluación, deduplicación y almacenamiento. |
| BE-06 | Formularios y detalles DNS/TLS; escenarios PASS/FAIL/ERROR. | DTO definitivos, evaluación y persistencia. |
| BE-07 | Metadatos, estados y descarga preparada con integridad local. | Carga desde sondas, identidad, autorización, almacenamiento e idempotencia. |
| BE-08 | Seguimiento, correlación, historial, filtros y harness de cliente. | Coherencia con PostgreSQL y prueba integral con backend y hardware. |

## 16. Pasos para la conexión definitiva

Backend y Firmware deben revisar [los contratos propuestos](../../contracts/README.md), acordar rutas y definir qué vectores están implementados. Si cambian nombres o DTO, se actualizan juntos versión, schemas, fixtures, validadores y adaptadores de los clientes.

El servidor debe exponer su manifiesto de compatibilidad, destinos y límites; ampliar los DTO reutilizados y emitir resultados con correlación completa. Después el operador podrá comprobar compatibilidad y habilitar el recorrido. Cambiar un booleano local no constituye una integración terminada.

La aceptación final necesita comprobar identidad y permisos, objetivos autorizados, TLS, caducidad, deduplicación, persistencia y PCAP en el servidor. Son dependencias documentadas; no se implementaron dentro de las aplicaciones.

## 17. Verificación y documentos

- [VERIFICACION.md](VERIFICACION.md): comandos, resultados y omisiones.
- [CAMBIOS.md](CAMBIOS.md): archivos y decisiones de compatibilidad.
- [Contratos](../../contracts/README.md): DTO, rutas propuestas, evento y topics.
- [Capturas](capturas/): evidencia visual de interfaz, no de auditoría física.

Las referencias técnicas consultadas incluyen [Angular HttpClient](https://angular.dev/guide/http/making-requests), [JSON Schema](https://json-schema.org/understanding-json-schema/reference/object) y Android. Los schemas de esta entrega pertenecen a una propuesta del consumidor: no se atribuye su aprobación a Backend o Firmware.

## 18. Archivos de entrega

- [APK Android de depuración](entrega/NetGuard-NG-Edge-debug.apk).
- [Frontend web compilado](entrega/NetGuard-NG-Edge-web.zip).
- [Fuentes de frontend y documentación](entrega/NetGuard-NG-Edge-frontend-fuentes.zip), sin código de backend ni firmware.
- [Instrucciones del paquete](entrega/LEEME.md) y [hashes SHA-256](entrega/SHA256SUMS.txt).

La copia del APK junto al proyecto está en frontend/Android-Final/entrega/ng-edge. Se conservaron los archivos de entrega anteriores. El APK es de desarrollo; la publicación oficial necesita la firma de distribución del equipo.
