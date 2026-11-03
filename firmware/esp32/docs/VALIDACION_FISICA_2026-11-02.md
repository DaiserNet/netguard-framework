# Validación física del firmware y revisión de historias

Revisión del 2 de noviembre de 2026, America/Mexico_City. La evidencia utiliza UTC del 3 de noviembre. **Firmware probado: el de este proyecto, `firmware/esp32/netguard_micro`, versión 1.1.0**, cargado realmente en el ESP32 conectado a `/dev/ttyUSB0`. No se sustituyó por firmware-test ni por simuladores. HU-011 sigue excluida.

El firmware quedó probado para registro HTTP, MQTT 5 con mTLS, heartbeat, conexión TCP, reconocimiento limitado y eventos de ejecución. Se corrigieron sus carencias de estados, tiempos, caducidad, errores de cola y recuperación del registro. **La integración completa sigue bloqueada porque el backend no consume los resultados**: una prueba física termina y publica COMPLETED, pero la API conserva SENT, evaluación null y nodo EXECUTING. No se modificó backend ni frontend para simular ese cierre.

## Cambios aplicados dentro del firmware

- Publicación de RECEIVED y RUNNING antes de las sondas, y COMPLETED o ERROR al terminar. Errores de validación con identidad correlacionable generan un evento ERROR sin sondas; mensajes sin identidad válida se descartan.
- Resultado con timestamp UTC, startedAt, duración monotónica en ms, observedResult y latencia en ms, conservando diagnóstico, errno y latencia en microsegundos por puerto. Un error técnico de sonda produce estado ERROR. No se calcula PASS/FAIL en el ESP32.
- Validación de la fecha ISO8601, rechazo de órdenes de más de 60 s o de más de 5 s en el futuro, expiresAt opcional acotado a 60 s y rechazo de schemaVersion desconocida. Se acepta la orden legacy del backend, que todavía no envía schemaVersion.
- Revisión de caducidad al salir de la cola y después de publicar eventos. Se amplió auditId/targetId a 100 caracteres para alinearlos con los límites del backend.
- Heartbeat con ERROR y errorReason cuando el worker detecta un fallo técnico interno; ACTIVE/EXECUTING se conservan como estados de disponibilidad. Los errores de órdenes inválidas no convierten automáticamente la salud del nodo en ERROR.
- Espera para encolar cada publicación limitada a 30 s, en lugar de bloquear indefinidamente. Cola completa produce COMMAND_QUEUE_FULL. La cola sigue limitada a cuatro pendientes y un worker.
- Re-registro después de obtener nuevamente IP, aunque sea la misma, utilizando una generación de conexión Wi-Fi.
- Build Linux mediante tools/build.sh, detección del SDK local en las pruebas host y versión de contenedor fijada a v6.1. Se comprobó que el tag existe; no se ejecutó el build del contenedor.
- Nuevas herramientas de prueba física y contraste con la API. El capturador serie verifica si el puerto está ocupado en Linux, para evitar interferir con una carga.

El formato de telemetría 1.0 es una **propuesta explícita del firmware**; no se presenta como un DTO aprobado por el backend, cuyo consumidor aún falta. Para reconocimiento se conserva resultado por puerto y se evita inventar una observación única cuando hay resultados mixtos.

## Entorno y reproducibilidad

| Elemento | Comprobado |
|---|---|
| Dispositivo | ESP32-D0WD-V3 rev 3.1, flash de 4 MiB, MAC d4:e9:f4:fa:b6:2c |
| SDK | ESP-IDF 6.1.0 instalado mediante EIM; MQTT 1.0.0 y cJSON 1.7.19 del lock del proyecto |
| Imagen final | 992464 bytes; partición factory de 1 MiB, aproximadamente 5.4% libre |
| SHA256 de aplicación | 8cd240a81f1c922ea09dd8af7ab45a854b0c35fe1c731fd9f2b2ef5308805e37 |
| Identidad provisionada | esp32-test-001, certificado cliente y username propios del perfil backend de prueba |
| Red física | ESP32 192.168.0.15, host 192.168.0.22, servicios locales; no se acredita aislamiento sin WAN |
| Registro | http://192.168.0.22:3000/api/v1/nodes/register |
| Broker nativo | mqtts://192.168.0.22:8884, MQTT5, TLS, contraseña, mTLS y ACL originales del backend |
| Destino permitido | Solo 192.168.0.22 y puertos 8088, 6553, 8089–8094 |
| Hora | Servidor NTP temporal local en 192.168.0.22:123; sin recurrir a NTP público |
| Backend | Copia temporal del código ya preparada en la revisión previa; Node 22.16.0; sin cambios de implementación |
| Base de datos | netguard_review_hu003_005, separada de netguard_dev; PostgreSQL 17 del Lite |
| Broker de prueba | EMQX 5.8.8 disponible localmente; no se certifica aquí la imagen 5.8.0 del Compose original |

La identidad esp32-test-001 ya tenía un registro de prueba en esa base. Las pruebas físicas actualizaron versión, IP y actividad por upsert, conservando registeredAt. Esa fecha anterior no se presenta como la fecha del primer arranque de esta placa.

Antes de cargar se respaldaron bootloader, aplicación previa y NVS, sin borrarla. La copia está en `netguard_micro/tests/out/pre-test-boot-app-nvs.bin`, protegida e ignorada por Git, porque puede contener secretos. No se publica el binario provisionado ni la flash de respaldo. Los PEM, sdkconfig y claves también permanecen ignorados.

Hubo un intento fallido a 460800 baudios y una carga interrumpida al abrir prematuramente el monitor. Se repitió la carga completa a 115200 y se obtuvo **Hash of data verified**. Todos los resultados finales corresponden a esa carga verificada. El guard de puerto del capturador evita repetir esa interferencia.

## Pruebas ejecutadas

| Prueba | Resultado y alcance |
|---|---|
| Unity host | 18 pruebas, cero fallos. Incluye sockets instrumentados, fechas/caducidad, eventos y ERROR técnico. |
| Unity en la placa | 16 pruebas, cero fallos; las dos de sockets instrumentados son exclusivas del host. |
| Registro físico contra NestJS/Prisma | HTTP aceptado desde la placa, versión 1.1.0, IP real y segmento. Reinicios conservan identidad y una fila. |
| MQTT físico nativo | Conexión mTLS y SUBACK de comandos QoS1; publicación de heartbeat/telemetría sobre topics nativos. |
| Heartbeat | Intervalos cercanos a 4 s; continúa durante pruebas y saturación de cola. |
| TCP permitido | 8088 devuelve ALLOWED/CONNECTED; se conserva duración real y latencia. |
| Rechazo TCP | 6553 y otros puertos sin servicio devuelven BLOCKED/CONNECTION_RESET en esta LAN. No se atribuye a una regla de firewall. |
| Timeout TCP | Fixture local con backlog de escucha ocupado: 8089 devuelve BLOCKED/TIMEOUT, errno 116, latencia 510.932 ms. El plazo de select es 500 ms; no es un límite duro de pared por lwIP/FreeRTOS. |
| Reconocimiento | Ocho puertos, un ALLOWED y siete BLOCKED con diagnóstico por puerto. Solo la lista permitida. |
| Fragmentación MQTT | Orden de más de 1024 y hasta 2048 bytes ejecutada con correlación correcta. |
| Rechazos | IP ajena, puerto no permitido, lista vacía, versión desconocida y orden caducada devuelven ERROR. Log serie sin sondas correspondientes. |
| Duplicación inmediata | Un solo NG_TCP para la orden repetida. Se toleró la retransmisión idéntica del resultado por QoS1. |
| Duplicación tras reinicio | Misma orden admitida previamente: log Duplicado y cero sondas nuevas; deduplicación NVS real. |
| Saturación | Ráfaga de 12 órdenes: cinco admitidas y siete COMMAND_QUEUE_FULL; sin cuelgue. |
| Recursos | 17 sondas en la batería final; min_heap 127672 bytes, worker stack mínimo observado 4836 bytes y heartbeat 2816 bytes. No equivale a una prueba prolongada de fugas. |
| Certificado de servidor no confiable | Se cambió temporalmente solo el certificado del broker de revisión: la placa rechazó el handshake con -0x2700. No hubo heartbeat y el backend pasó a INACTIVE. |
| Restauración TLS | Restituido el certificado válido, reconectó, restauró la suscripción y volvió a ACTIVE. |
| Negativas de infraestructura | Cliente host rechazado por contraseña incorrecta y por ausencia de certificado cliente; puerto 1883 del host cerrado. No se atribuyen esas negativas a la placa. |
| Caso desde API | Caso CONNECTIVITY creado con JWT y despachado por REST; el ESP32 publica RECEIVED/RUNNING/COMPLETED y ALLOWED. La API conserva SENT y evaluation=null. |
| Reconocimiento desde API | Comando llega sin parameters.ports: ERROR EXPLICIT_PORTS_REQUIRED. No se inventa una lista de puertos en firmware. |
| Referencias y contención | Casos con origen/objetivo inexistente reciben 404; activo con IP pública recibe 422. |
| Autenticación | POST de caso sin JWT recibe 401, pero GET de ejecución sin JWT recibe 200. Brecha del backend. |
| Historial y tiempo real | /audits devuelve 404. Handshake WebSocket en /realtime devuelve 404, sin upgrade. |

La captura PCAP sigue pendiente: el usuario de ejecución no dispone de permiso de captura de red. Los mensajes MQTT del observador y la serie son evidencia de aplicación, no una captura de paquetes cifrados.

## Matriz de las historias originales

| Historia | Dictamen después de las pruebas | Pendiente fuera del firmware o evidencia faltante |
|---|---|---|
| HU-001 Entorno aislado | No acreditada físicamente | Laboratorio doméstico con gateway; no se probó ausencia de WAN/DNS externo. |
| HU-002 Servicios base | Operación de prueba verificada | Health HTTP 200 y DB/MQTT up; no se modificó ni se certificó el despliegue original completo. |
| HU-003 Registro | Parte firmware verificada contra backend real | Dashboard no probado y registro HTTP sin autenticación del dispositivo en el backend. |
| HU-004 MQTT/TLS | Transporte físico y rechazo de broker inválido verificados | PCAP pendiente; credenciales incorrectas/sin certificado probadas con cliente host, no mediante otra carga en placa. |
| HU-005 Disponibilidad | Heartbeat, ausencia y recuperación físicos verificados; historia parcial | Backend no libera EXECUTING al terminar ni vence ERROR a INACTIVE; falta tiempo real. ERROR técnico se probó unitariamente, no agotando recursos de la placa. |
| HU-006 Topología | API devuelve nodo físico, segmento y activos de prueba | Falta propagación en vivo al grafo y validación de UI. |
| HU-007 Casos | Criterios de definición y referencias comprobados por API | Registro/validación de capacidades por arquitectura es ampliación del plan aún ausente. |
| HU-008 Orden de auditoría | Despacho API→ESP32 y eventos físicos comprobados; historia parcial | Backend no registra esos eventos ni el estado final; UI no completa el recorrido. |
| HU-009 Conectividad | Vector físico verificado, incluido timeout y latencia en ms | Falta recepción/persistencia productiva del resultado y demostrar segmentación real con control positivo. |
| HU-010 Reconocimiento | Worker físico de ocho puertos verificado; integración bloqueada | Backend no modela/envía lista explícita ni evalúa hallazgos por puerto. |
| HU-012 Telemetría | Firmware emite resultados/eventos correlacionados | Falta consumidor backend que valide, cierre ejecución, libere nodo y emita notificaciones. |
| HU-013 Evidencia | Datos técnicos/timestamps emitidos; historia sin cierre | Falta persistencia inmutable, snapshots e historial recuperable por auditoría. |
| HU-014 Evaluación | No se calcula en firmware, conforme a la división acordada | Falta evaluador PASS/FAIL/ERROR en backend. |
| HU-015 Tiempo real | Eventos disponibles por MQTT | Falta gateway/SSE backend y recorrido al dashboard. |
| HU-016 Historial | Bloqueada en backend | API /audits inexistente; no hay generación persistida de banners/recomendaciones. |
| HU-017 Contención | Allowlist firmware y controles HTTP negativos comprobados | Falta aislamiento físico, vinculación de evidencia e invalidación ante fuga; no se probó egress real. |
| HU-018 Acceso | Login y protección de escritura comprobados; parcial | Lecturas de auditoría sin JWT siguen expuestas. |

HU-011 está excluida del desarrollo y de la aceptación. Eso no excluye TLS de transporte. FW-11 del plan se refiere a TCP_PORT_CHECK y es un identificador diferente. Las 39 historias FW/EDGE/INT del documento son una descomposición propuesta; no se declara terminado un agente Edge que no existe en este repositorio.

## Evidencia conservada

- [Resumen y hash de imagen](evidencia_2026-11-02/resumen.json).
- [Comprobaciones y resultados físicos](evidencia_2026-11-02/pruebas_fisicas.json).
- [Serie filtrada de sondas, validadores, TLS y arranque final](evidencia_2026-11-02/serie_filtrada.txt).
- [Deduplicación después de reiniciar](evidencia_2026-11-02/deduplicacion.json).
- [Ausencia y recuperación con cambio controlado de certificado](evidencia_2026-11-02/recuperacion_tls.json).
- [Caso CONNECTIVITY despachado por backend](evidencia_2026-11-02/backend-connectivity.json).
- [Caso RECONNAISSANCE despachado por backend](evidencia_2026-11-02/backend-recon.json).
- [Negativas de referencias](evidencia_2026-11-02/referencias_invalidas.json) y [TLS desde cliente host](evidencia_2026-11-02/mqtt_negativas.txt).

Los logs completos permanecen bajo tests/out, ignorados. La evidencia filtrada no incluye claves, contraseñas, tokens JWT ni la flash provisionada.

## Cómo repetir

Con sdkconfig y certificados locales ya provisionados para el dispositivo y el backend que se va a probar:

```bash
cd firmware/esp32/netguard_micro
bash tools/build.sh
python3 tests/run_host.py
# Cerrar monitores antes de cargar y esperar que flash termine con hash verificado.
bash tools/build.sh -p /dev/ttyUSB0 -b 115200 flash
```

Usar el Python de ESP-IDF para las herramientas que necesitan pyserial o validación TLS del entorno. Abrir el monitor antes de empezar las mediciones: abrirlo puede provocar un reinicio del adaptador/placa.

```bash
python tools/capture_serial.py --port /dev/ttyUSB0 --reset --seconds 120 \
  --out tests/out/repeticion-serie.log
# En otra terminal, con el monitor ya abierto:
python tools/physical_suite.py --backend /ruta/al/backend-configurado \
  --timeout-port 8089 --timeout-fixture --burst 12 \
  --serial-log tests/out/repeticion-serie.log
python tools/backend_contract_check.py --backend /ruta/al/backend-configurado
```

physical_suite requiere una base de revisión y un nodo físico ACTIVE con versión 1.1.0, la lista de ocho puertos indicada, broker nativo en 8884 y destino en el host. El fixture timeout vive durante toda la suite y solo ocupa un backlog local. El backend puede quedar en EXECUTING incluso después de órdenes directas si observa ese heartbeat: es la limitación documentada de su cierre, no una razón para re-registrar artificialmente desde el firmware después de cada prueba.

No hay garantía general de exactamente una ejecución ni entrega durable: la deduplicación retiene 16 IDs y la outbox MQTT no sobrevive a corte eléctrico. Una observación encolada o con PUBACK no acredita persistencia de aplicación. Permanecen pendientes ensayos prolongados, pérdida real del AP/cambio de IP en esta revisión, fallos técnicos físicos y segmentación aislada. El resultado no demuestra ausencia universal de fugas ni conformidad de firewall por un simple RST/timeout.

## Estado al terminar

El ESP32 conserva **1.1.0**, identidad esp32-test-001 y perfil backend nativo; NVS no se borró. Un último reinicio confirmó otra vez Unity, registro, mTLS y heartbeat, y el nodo quedó ACTIVE. Las ejecuciones de prueba que el backend no cerró siguen en SENT; el reinicio no se presenta como cierre de esas auditorías.

Se dejan activos el backend temporal de revisión, PostgreSQL de Lite, el broker netguard-firmware-mqtt en 8884 y el NTP local netguard-firmware-ntp, necesarios para continuar usando ese perfil. Lite conserva sus servicios previos y sus simuladores permanecen detenidos. Los monitores de prueba se cierran. No se hicieron commits ni se modificó código fuera de firmware/.
