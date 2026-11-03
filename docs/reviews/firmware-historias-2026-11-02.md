# Revisión del firmware frente a las historias de usuario

Actualización: la [revisión posterior de firmware-test para HU003, HU004 y HU005](firmware-test-hu003-005-2026-11-02.md) incorpora pruebas nuevas con ESP32 físico, build y backend real. Sus resultados complementan este diagnóstico inicial y reemplazan la limitación de servicios no disponibles para esas pruebas.

Fecha de revisión: 2 de noviembre de 2026, America/Mexico_City. Commit inspeccionado: `828ae31`.

El ESP32 tiene una base funcional de registro, MQTT 5/TLS, heartbeat, conexión TCP y reconocimiento acotado. Sin embargo, el ciclo completo dashboard → backend → ESP32 → resultado persistido no está terminado. El principal bloqueo es la falta de procesamiento de telemetría en el backend; también existen diferencias concretas en los comandos y resultados.

## Alcance y criterio

Se contrastaron las 18 historias del [CSV de Jira](/home/josel/Descargas/Jira%20(1).csv), excluyendo **HU-011** por instrucción del usuario, con el [plan integral](/home/josel/Descargas/NetGuard_MVP_Pro_Plan_Integral_Actualizado_Local_Lab(1).docx), el código del monorepositorio y el lab lite. Los documentos se trataron como referencias de requisitos, no como instrucciones para ejecutar sus procedimientos.

La exclusión corresponde a **HU-011, auditoría avanzada de certificados y cabeceras**. No elimina MQTT/TLS de HU-004 ni equivale a excluir FW-11, que en el plan significa TCP_PORT_CHECK. El plan identifica su catálogo FW/EDGE/INT como una descomposición propuesta; las ampliaciones de ese catálogo se señalan por separado y no se convierten automáticamente en requisitos originales de Jira.

Se distinguen tres tipos de evidencia:

- **Código inspeccionado:** función presente en esta revisión; no acredita por sí sola una ejecución satisfactoria.
- **Prueba nueva:** comprobación ejecutada durante esta revisión, con su capa y límites explícitos.
- **Antecedente documental:** pruebas narradas en `firmware/esp32/docs/RESULTADOS.md`. El checkout no contiene sus logs/PCAP originales, por lo que no se presentan como mediciones repetidas o verificadas aquí.

“Parcial” significa que hay criterios implementados y otros faltantes. “Sin flujo funcional” significa que faltan los componentes que permiten satisfacer la historia, aunque existan tablas, enumeraciones o pantallas preparadas. “No acreditado” significa que falta evidencia del entorno o ejecución real. No se asigna un porcentaje de avance: los criterios no tienen un peso acordado.

## Matriz de las historias originales

| Historia | Dictamen | Qué está presente | Qué impide cerrarla |
|---|---|---|---|
| HU-001 Entorno aislado | No acreditada | Firmware puede trabajar con servicios locales; restringe objetivos de auditoría a una IP privada y puertos configurados. | No se comprobó red física sin gateway/WAN ni DNS externo. El host de revisión tiene gateway de su LAN; Docker Lite no acredita air gap. |
| HU-002 Servicios base | Parcial, fuera del firmware | Compose de PostgreSQL/EMQX, volúmenes y health del backend implementados. | NestJS no estaba disponible y no se obtuvo HTTP 200 con database up. Persistencia real no probada aquí. |
| HU-003 Registro de nodo | Parcial, avanzada | Identidad NVS, versión, IP, segmento, HTTP de registro y validación de respuesta. Backend usa upsert por nodeId y conserva registeredAt en actualización. Tres pruebas del stub pasan. | Falta ESP32 → NestJS → PostgreSQL → dashboard. El registro HTTP no autentica al dispositivo: cualquiera que alcance la ruta puede intentar registrar una identidad. Esto afecta la intención de autenticación de la historia. |
| HU-004 MQTT/TLS seguro | Parcial, transporte Lite comprobado | Firmware exige mqtts y CA; perfil backend requiere certificado/clave de cliente. Broker Lite pasó MQTT5/TLS/QoS1 y negativas de credenciales, CA no confiable y topic ajeno. | Pruebas nuevas desde host/contenedor, no desde ESP32. Falta integración con broker mTLS del backend y captura de tráfico. La CA Lite falla la validación estricta de Python 3.13 por keyUsage ausente. |
| HU-005 Disponibilidad | Parcial | Heartbeat cada 4 s, ACTIVE/EXECUTING local; backend actualiza actividad, admite ERROR y detecta inactividad. | No hay cierre de resultados que libere EXECUTING; el cron no pasa ERROR a INACTIVE aunque venza el umbral. Firmware no reporta ERROR en su heartbeat. Faltan eventos en vivo del servidor. |
| HU-006 Topología | Parcial, fuera del firmware | Endpoint de segmentos/activos/nodos/enlaces y grafo Angular. | Falta canal de eventos del backend para actualizar estados. La respuesta del grafo no incluye lastActivityAt, necesario para el criterio de topología de HU-005. |
| HU-007 Casos de prueba | Mayormente implementada en backend; cierre parcial | Guarda auditId, origen, destino, protocolo, puerto, vector y esperado; comprueba existencia de nodo y activo. | No valida pertenencia del nodo a un segmento existente; el registro permite segmento libre. RECONNAISSANCE no modela lista de puertos. Falta prueba real de API/BD. |
| HU-008 Orden desde dashboard | Parcial | Selector de nodo ACTIVE, bloqueo visual, comando MQTT, creación PENDING y cambio a SENT. | Firmware no publica RECEIVED/RUNNING; backend no procesa fin de ejecución. La exclusión de ejecuciones simultáneas no está garantizada entre solicitudes concurrentes. |
| HU-009 Conectividad TCP | Núcleo funcional cumplido; integración parcial | Socket no bloqueante, plazo de 500 ms, cierre, ALLOWED, BLOCKED por RST/rechazo/timeout y diagnóstico. El C real pasó conexión y rechazo en host. | Resultado provisional usa ports[].observed y latencyUs, en lugar del campo observado acordado y latencia en ms; falta ingesta del backend y prueba nueva en placa. No se repitió timeout físico. |
| HU-010 Reconocimiento controlado | Parcial, bloqueada desde backend | Worker secuencial, lista explícita de 1–8 puertos, allowlist, observación/latencia/errno por puerto y JSON. | Backend nunca envía parameters.ports; un comando suyo de reconocimiento es rechazado con EXPLICIT_PORTS_REQUIRED. Falta evaluación de puertos expuestos contra política y persistencia. |
| HU-012 Ingesta de telemetría | Sin flujo funcional | Existen modelos Prisma de telemetría y ejecución. | No hay TelemetryMqttConsumer ni equivalente que valide correlación, cierre ejecución, libere nodo y emita WebSocket. |
| HU-013 Evidencia | Sin flujo funcional | Tablas y relaciones de TestExecution, TelemetryEvent y AuditEvidence previstas. | No hay servicio que persista resultados/snapshots y permita recuperarlos por auditoría. El esquema por sí solo no garantiza inmutabilidad. |
| HU-014 Evaluación | Sin flujo funcional | Enumeraciones PASS/FAIL/ERROR y columnas de evaluación. | No hay evaluador ni ruta de procesamiento que compare esperado y observado. |
| HU-015 Tiempo real | Parcial de interfaz; servidor faltante | Cliente WebSocket, seguimiento de ejecución, componentes de resultados y filtros Angular. | No hay gateway WebSocket/SSE del backend que produzca los eventos esperados. Configurar WsAdapter no crea un servidor de eventos. |
| HU-016 Historial | Parcial de interfaz; API faltante | Pantallas, filtros y cliente HTTP de auditorías. | El frontend pide /api/v1/audits y /audits/:id, pero no existen esos controladores. No hay historial persistido ni banners/recomendaciones generados por los vectores actuales. |
| HU-017 Contención | Parcial | Allowlist adicional en firmware; backend exige activo declarado, restringe rangos IP y valida CIDR al crear activos. | No verifica CIDR del segmento al despachar; permite segmentos sin CIDR. Faltan evidencia vinculada, invalidación por fuga y pruebas físicas de no salida. |
| HU-018 Acceso autorizado | Parcial | Login/JWT, guards Angular y protección de POST de creación/ejecución. | GET de casos y de ejecuciones, entre otros, no requieren JWT y exponen datos de auditoría. No existe guard global que cubra esas lecturas. |

No hay evidencia suficiente para marcar las 17 historias como aceptadas integralmente. Sí hay criterios del firmware satisfechos de forma aislada, especialmente el motor de HU-009 y buena parte del registro, transporte y reconocimiento de HU-003/004/005/010. Las carencias de backend no deben atribuirse como falta de sockets o MQTT del ESP32.

## Bloqueos verificables en código

### Resultados sin consumidor y estados incompletos

Los [módulos del backend](../../backend/src/app.module.ts) contienen salud, nodos, autenticación, topología y casos. Las suscripciones funcionales encontradas son de heartbeat; no existe procesamiento de resultados, evaluación o escritura de evidencia. El [worker](../../firmware/esp32/netguard_micro/main/ng_worker.c) ejecuta y publica un único resultado; no emite RECEIVED ni RUNNING.

En [NodesService](../../backend/src/modules/nodes/nodes.service.ts), un heartbeat ACTIVE no cambia un nodo que ya está EXECUTING. Mantenerlo ocupado hasta recibir un resultado válido es razonable, pero falta justamente ese consumidor. Con heartbeats continuos puede quedar ocupado indefinidamente. Además, el detector de inactividad solo incluye ACTIVE y EXECUTING, incumpliendo el criterio que pide INACTIVE desde cualquier estado anterior.

### Comando de reconocimiento incompatible

[TestCasesService, construcción del comando](../../backend/src/modules/test-cases/test-cases.service.ts) publica `parameters: { timeoutMs }`, sin puertos. El [parser C](../../firmware/esp32/netguard_micro/components/ng_core/ng_core.c) exige `parameters.ports` para RECONNAISSANCE. El DTO y TestCase tampoco tienen un campo de lista. No es suficiente configurar un solo port o cambiar el topic: hay que acordar, validar, guardar y enviar la lista autorizada.

### Contrato de salida provisional

`ng_result_json` publica `schemaVersion: firmware-provisional-1`, status COMPLETED y `ports[]` con observed, diagnostic, errno y latencyUs. No incluye timestamp de medición ni duración global; aun si un probe devuelve ERROR, el estado superior sigue siendo COMPLETED. Esto exige definir la diferencia entre ejecución terminada y fallo técnico, así como su evaluación; actualmente el backend no implementa ninguna de las dos rutas de interpretación.

No corresponde afirmar incompatibilidad con un DTO de telemetría definitivo, porque ese DTO no existe. Sí existe una brecha respecto de HU-009 y de los campos que requiere la trazabilidad de HU-013.

### Topics y seguridad diferentes entre perfiles

| Elemento | Backend | Lite |
|---|---|---|
| Comandos | netguard/nodes/{id}/command | netguard/v1/nodes/{id}/commands |
| Resultados usados por firmware | netguard/nodes/{id}/telemetry | netguard/v1/nodes/{id}/results |
| Autenticación | CA, certificado cliente y contraseña | CA de servidor y contraseña |
| Identidad MQTT | Username/CN igual al nodeId | Usuario de desarrollo distinto del identificador del nodo |

El firmware tiene ambos perfiles explícitos. La prueba negativa confirmó que Lite deniega el namespace del backend. Por tanto, un éxito con Lite no prueba integración con NestJS.

### Validación de identidad y concurrencia

`processHeartbeat` prioriza el nodeId del cuerpo sobre el del topic, sin exigir igualdad. Un nodo con permiso para publicar en su propio topic puede intentar actualizar otro nodeId registrado mediante el cuerpo; la ACL por topic no corrige esta validación de aplicación.

El backend consulta ACTIVE antes de su transacción y luego actualiza el nodo por nodeId sin condicionar el cambio al estado anterior. Dos solicitudes concurrentes pueden superar la consulta y crear dos ejecuciones. La transacción agrupa escrituras, pero no implementa una reserva exclusiva por sí sola. El worker físico es secuencial; eso evita sockets simultáneos en la placa, pero no dos órdenes de backend admitidas para el mismo nodo.

El registro HTTP tampoco exige prueba de identidad y restablece ACTIVE. Un re-registro durante una ejecución puede liberar administrativamente el nodo sin cerrar esa ejecución.

### Caducidad y límites de deduplicación

El parser exige timestamp como texto, pero no valida su fecha, antigüedad ni expires_at. La deduplicación NVS conserva 16 IDs y registra la admisión antes de ejecutar. Tras desplazar un ID antiguo puede aceptarse nuevamente; tampoco existe recuperación persistente del resultado si se pierde alimentación después de admitir la orden. Esto limita FW-07/09 y no equivale a una garantía general de exactamente una ejecución y entrega durable.

### Observación de bloqueo y prueba de segmentación

El C mapea ECONNREFUSED/ECONNRESET/ETIMEDOUT a BLOCKED. Eso coincide con el criterio textual de HU-009. Sin embargo, un puerto sin servicio también produce rechazo: no demuestra por sí mismo que un firewall filtró el tráfico. El plan exige conservar diagnósticos y un control positivo. Para la tesina hay que distinguir cumplimiento de esa regla de clasificación de la demostración física de segmentación.

## Construcción frente al catálogo del plan

| Historias de implementación | Situación observada |
|---|---|
| FW-01 Arranque y FW-04 identidad | Implementados con NVS, configuración y fallback MAC. Falta repetición física en esta revisión y autenticación completa del registro. |
| FW-02 Red aislada | Wi-Fi DHCP, reconexión y configuración de hora local presentes. Aislamiento físico no acreditado. |
| FW-03 MQTT/TLS | Implementado; transporte Lite verificado desde clientes host. Negativas en placa y mTLS backend pendientes. |
| FW-05 Registro y capacidades | Registro básico implementado; no publica tipo MICRO, capabilities, límites ni contrato versionado de registro. Backend tampoco los modela. |
| FW-06 Heartbeat | Implementado cada 4 s; no configura Last Will. Propagación completa de estados pendiente. |
| FW-07 Validación | Límites JSON, identidad, IP, puertos, vector y duplicación de claves implementados. Falta caducidad y versión de comando. |
| FW-08 Estados | Falta publicación de RECEIVED/RUNNING/ERROR y su consumo. |
| FW-09 Deduplicación | Implementación NVS acotada a 16 IDs; garantías limitadas por expulsión y pérdida de resultados. |
| FW-10 TCP_CONNECT | Implementado y comprobado en host contra objetivo real. Nueva prueba ESP32 pendiente. |
| FW-11 TCP_PORT_CHECK | No hay operación diferenciada en el parser/resultado. La conectividad a un puerto existe como CONNECTIVITY, pero no la semántica separada propuesta. No confundir con HU-011 excluida. |
| FW-12 LIMITED_RECON | Implementado para una IP y hasta ocho puertos; bloqueado por comando backend incompleto. |
| FW-13 Tercer vector | HID/REACHABILITY no implementados. Es ampliación condicional del plan, no criterio independiente de Jira. |
| FW-14 Telemetría | Salida provisional al broker; faltan contrato aceptado, tiempos completos y persistencia. |
| FW-15 Errores | errno y diagnóstico conservados; falta estado de error de ejecución/publicación y evaluación backend. |
| FW-16 Recursos | Cola de 4, JSON de 2048 bytes, un worker y outbox de 16 KiB. Saturación y pérdida de conexión prolongada no probadas aquí. El worker puede esperar indefinidamente a encolar resultados. |
| FW-17 Build y release | Target esp32, versión 1.0.0 y lock de dependencias presentes. No se reprodujo build: faltan IDF/cJSON gestionado. Devcontainer usa latest y wrapper de build es Windows; falta cierre de release reproducible con artefactos/checksum. |
| FW-18 Calidad | Hay Unity y utilidades físicas; se repitió el stub y el motor TCP host. Falta suite completa reproducida, evidencia física accesible y pruebas integrales. |
| EDGE-01…14 | La carpeta Edge solo contiene README. No hay agente Go que permita acreditar estas historias. Su simulador Python en Lite no lo sustituye. EDGE-08/TLS avanzado queda fuera del desarrollo pedido con HU-011. Las demás ampliaciones requieren confirmar su adopción. |
| INT-01…07 | Integración parcial: contratos divergentes, sin negociación de capacidades, evaluador, evidencia ni eventos del servidor. INT-07 no es demostrable sin agente Edge físico. |

## Pruebas ejecutadas en esta revisión

| Prueba | Resultado | Alcance |
|---|---|---|
| GET 127.0.0.1:3000/api/v1/health | Connection refused | No hubo respuesta del backend real. |
| GET 192.168.50.10:3000/api/v1/health | Timeout | La dirección de la documentación anterior no corresponde a la LAN actual. |
| Fixture API 127.0.0.1:8000 | Connection refused | Permaneció detenida; no se usaron resultados mock como aceptación. |
| test_stub.py | 3 tests OK | HTTP local: upsert en memoria, campos estrictos/400 y recuperación de 503. No PostgreSQL ni placa. |
| run_host.py de Unity | No ejecutable | No hay managed_components/cJSON; tampoco toolchain ESP-IDF disponible. No se cuenta como fallo de lógica ni como suite aprobada. |
| Compilación GCC del motor TCP real | Correcta, con Wall/Wextra/Werror | ng_tcp.c sin editar más funciones de política extraídas literalmente de ng_core.c; no incluye parser JSON, MQTT ni FreeRTOS. |
| C TCP a 192.168.0.22:8088 | ALLOWED / CONNECTED / errno 0 / 0.156 ms | Servicio Docker real, origen host. |
| C TCP a 192.168.0.22:6553 | BLOCKED / CONNECTION_REFUSED / errno 111 / 0.056 ms | Puerto sin servicio; no prueba de firewall ni timeout. |
| C TCP a puerto 80 o IP .23 no autorizados | ERROR / UNAUTHORIZED_TARGET / errno 13 | Rechazo por política antes de crear socket según código; sin captura de paquetes en esta revisión. |
| lab_check.py con Python 3.13 del host | Falla TLS | CA cert does not include key usage extension; no se desactivó verificación. |
| lab_check.py con imagen local Python 3.12 | TLS 1.3, cadena/SAN y roundtrip MQTT5 QoS1 OK | Políticas de verificación predeterminadas de ese runtime; no desmiente el defecto de CA detectado por 3.13. |
| Namespace backend contra ACL Lite | Denegado | Confirma incompatibilidad entre perfiles. |
| Contraseña MQTT incorrecta | Rechazada | Cliente de prueba contra EMQX real. |
| Certificado de broker no confiable | Rechazado | Contexto TLS predeterminado sin confiar en CA local. |
| Nodo Micro publica heartbeat en topic de Edge | Denegado | ACL negativa real con identidad de desarrollo Micro. |
| Puerto 1883 del host | Connection refused | Verifica exposición del host; no equivale a inspección de todos los listeners internos. |

Los contenedores existentes estaban detenidos. Solo se iniciaron temporalmente EMQX y tcp-target, sin reprovisionar credenciales, cambiar configuración o borrar volúmenes; se detuvieron al concluir. Los clientes auxiliares usaron imágenes ya disponibles y no modificaron el firmware. No se conectó, compiló ni flasheó una placa en esta revisión. El backend carecía de runtime Node/dependencias disponibles para iniciar su API y ejecutar Jest; no se inventaron sus respuestas a partir del stub.

El antecedente RESULTADOS.md describe build, Unity física, reconexión, 40 ejecuciones y capturas en Windows/COM9. Es información útil para orientar una repetición, pero los archivos citados bajo tests/out no están disponibles en este checkout.

## Orden de trabajo para poder cerrar historias

1. Acordar fixtures y esquemas de comando, evento y resultado, incluyendo lista de puertos, timestamps, unidades y errores. Mantener 500 ms por conexión según HU-009; diferenciarlo del presupuesto total de una ejecución.
2. Implementar RECEIVED/RUNNING y resultado/error en firmware, más consumidor backend con validación de identidad del topic, ejecución, nodo, objetivo y esquema. Persistir y liberar el nodo al finalizar de forma transaccional e idempotente.
3. Implementar evaluación y evidencia inmutable, endpoints de historial y eventos WebSocket; no considerar modelos Prisma o componentes Angular como servicios ya terminados.
4. Corregir reserva concurrente, transiciones ERROR/INACTIVE, identidad de heartbeat, autenticación de registro y protección JWT de consultas de auditoría.
5. Modelar y despachar puertos explícitos de reconocimiento, validar capacidades/compatibilidad antes del envío y revalidar segmento/CIDR en ejecución.
6. Corregir certificados de laboratorio mediante un procedimiento de renovación controlado; verificar TLS con clientes estrictos, mTLS backend y negativas desde ESP32.
7. Repetir en hardware el recorrido completo para ALLOWED, BLOCKED, desvío esperado/observado y fallo técnico, incluyendo reinicio de servicios y consulta posterior de evidencia. Agregar aislamiento físico sin WAN y control positivo de segmentación.

La siguiente entrega que más desbloquea el proyecto es el contrato y consumidor de telemetría con cierre de ejecución. Ampliar vectores antes de esa integración no permite cerrar HU-008/012/013/014/015/016.
