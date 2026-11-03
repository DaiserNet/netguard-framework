# Evidencia y criterios de aceptación — 2026-11-02

Registro histórico de la versión anterior. La [validación física de 1.1.0](VALIDACION_FISICA_2026-11-02.md)
incluye la nueva prueba en Linux, backend real y los cambios de estados/telemetría.

Este registro distingue implementación, pruebas host, servicios reales y placa.
No se afirma integración end-to-end por el hecho de que compile.

## Evidencia ejecutada

| Comprobación | Resultado observado | Alcance |
|---|---|---|
| git status inicial monorepo | netguard_micro completo sin seguimiento | Se amplió trabajo existente sin restaurar/resetear |
| Configuración/toolchain | ESP-IDF6.1.0, xtensa GCC15.2.0, targetesp32 | Compilación real, sin migración |
| Build incremental principal | EXIT0, binario0x787b0 bytes, partición0x100000, 53% libre | Tras máquina de registro y diagnósticos MQTT; antes de perfil físico |
| Unity host | **16 tests, 0 failures, 0 ignored** | C real de dominio y TCP; sockets instrumentados |
| Stub HTTP | **3 tests, OK** | HTTP real loopback, upsert en memoria,400/503; no es Prisma ni ESP32 |
| Docker ps | 6 contenedores Lite activos, PostgreSQL healthy | No se reconstruyó ni reprovisionó laboratorio |
| TCP PC→192.168.50.10:8088 | Conectado, errno0 | Servicio real publicado por Docker; origen PC |
| TCP PC→192.168.50.10:6553 | No conectado, errnoWindows10035 tras500 ms | Timeout en esa ruta; no afirmar RST |
| TLS PC→EMQX | TLSv1.3, cadena/SAN validados con Python3.12 | CA pública existente, sin desactivar validación |
| MQTT5/QoS1 | Roundtrip heartbeat dev PASS | Clientes de comprobación host, no placa/simuladores |
| ACL Lite negativa | Namespace Backend denegado | Confirma incompatibilidad de topics |
| Python3.14/TLS | Falló CA: falta keyUsage | Se documenta diferencia, no se altera CA |
| Backend127.0.0.1:3000 | Conexión no conseguida (10035) | No endpoint funcional demostrado ni registros Prisma |
| Backend al cerrar pruebas | GET /api/v1/health en127.0.0.1:3000 y192.168.50.10:3000 dio URLError, con stub detenido | Integración real bloqueada; no se inició/modificó Backend |
| COM9 | ESP32-D0WD-V3 rev3.1, dual core, cristal40 MHz | Identificación real con esptool; sin confundirlo con ESP32-S3 |
| Acceso COM9 | Cuatro procesos idf_monitor ocupaban el puerto; cerrados | Usuario autorizó cargar firmware; no se cerró VS Code/menuconfig |
| Preparar perfil Lite | Completado; Wi-Fi trasladado de defaults Kconfig a sdkconfig ignorado | Se conserva configuración del usuario y se vacían defaults versionables |

## Evidencia física posterior

Firmware Lite cargado realmente en COM9; hash verificado por esptool, sin borrar
NVS. Binario final tras corrección de pila: **0xED960 = 973152 bytes**, 7% libre
en la partición factory1MiB. La flash detectada es4MiB, pero se conserva la
configuración previa de imagen2MiB; no se migran particiones ni se agrega OTA.

| Ensayo físico | Resultado |
|---|---|
| Unity en ESP32 | 14 tests,0 failures; los2 tests instrumentados de sockets son sólo host |
| Arranque/pila | Primer ensayo detectó corrupción al ejecutar Unity en main_task; corregido con tarea startup16KiB, margen10576 bytes observado |
| Wi-Fi | WPA2-PSK, DHCP192.168.50.253, máscara255.255.255.0, gateway192.168.50.1 |
| TCP directo antes de MQTT | :8088 ALLOWED/CONNECTED; :6553 BLOCKED/TIMEOUT errno116 |
| HTTP registro | Validado desde IP real192.168.50.253 al stub3000; campos canónicos |
| MQTT | Conexión MQTT5/TLS y SUBACK de comando QoS1 confirmados por placa |
| Heartbeat | Serie cada4000ms; sin fallos de enqueue durante pruebas, independiente de worker y registro |
| TCP + recon | Dos ejecuciones iniciales y40 adicionales correlacionadas;60 probes en la serie40 |
| Rechazos | Duplicado, IP ajena, puerto80, recon vacío/>8 y JSON inválido rechazados sin nuevas líneas NG_TCP |
| Fragmentación | Comando>1024 y<=2048 bytes procesado y resultado ALLOWED correlacionado |
| Captura coordinada | Dos SYN autorizados a8088; ningún SYN a80; duplicado sin ejecución adicional |
| Heap/stack40 ejecuciones | min_heap140088 estable; heap por ejecución aprox147200–151980; worker mínimo4916 bytes, heartbeat2944 bytes libres |
| HTTP400 | Un intento en38s, cuerpo conservado48 bytes, heartbeat continúa |
| HTTP503 | Esperas medidas2115,4132,8213,17933,26870ms; heartbeat continúa |
| Recuperación HTTP/reinicio | HTTP200 después de503 y nuevo boot; registeredAt se conserva en stub (upsert) |
| Dedup NVS real | Replay previo tras cuatro resets y después del flasheo final no crea nueva conexión; control positivo sí conecta |
| Reconexión MQTT | Session takeover controlado; reconecta/restaura QoS1, una secuencia heartbeat; intervalos estabilizados4.063/4.266/4.062s desde PC |
| Ciclo AP10s | Pérdida Wi-Fi capturada; nueva asociación, DHCP.254/24, gateway.1; re-registro HTTP y MQTT/SUBACK restaurados |
| Cambio IP | .253→.254 sin reboot del ESP32; mismo nodeId, HTTP validado y contador heartbeat240→241 continúa, después4000ms |
| Ejecución tras ciclo AP | Nuevo TCP/recon correlacionado desde IP.254; nodo operativo con revisión final |

En el ciclo AP se detectó desconexión en uptime971104ms, nueva IP en1007454ms,
MQTT conectado en1008214ms y heartbeat reanudado en1011314ms. El arranque del AP
añadió tiempo a los10s apagado. La serie posterior mantiene intervalos4000ms.

El plazo de select se configura en500ms. La latencia total medida para timeout
fue aproximadamente507–517ms por cuantización/tarea de lwIP/FreeRTOS; no se
presenta como un límite de tiempo duro de500ms de pared. Los ALLOWED de la serie
estuvieron típicamente en9–20ms, con una primera conexión de420ms.

La primera captura de100s no abarcó el final de la serie: contiene35 SYN a8088
y17 a6553, y no demuestra los rechazos finales. Se realizó una segunda captura
coordinada con controles positivos y negativos. La NIC del host no observa todo
el tráfico unicast de una LAN conmutada: el rechazo de IP.11 se sustenta en código,
instrumentación y serie; no se afirma una captura completa del AP.

La estabilidad es evidencia de40 ejecuciones, no una prueba de vida útil ni de
ausencia universal de fugas. Los resultados físicos son observaciones de
conectividad; Lite no demuestra filtrado entre VLAN ni causa de firewall.

Los intentos iniciales de sockets/COM9 dentro del entorno restringido dieron
WinError10013/acceso denegado. Se repitieron las comprobaciones necesarias con
permiso del entorno; no se contabilizan esos fallos como resultados de firmware.
La primera invocación IDF falló por ESP_IDF_VERSION ausente; el wrapper fija el
entorno real instalado. El build completo posterior y el incremental finalizaron.

Advertencias de build: defaults/deprecaciones en Kconfig de ESP-IDF y validación
de includes entre esp_wifi/wpa_supplicant pertenecen al SDK instalado. Se conservó
sdkconfig del usuario; los defaults antiguos de segmento/target/NTP pueden tener
prioridad, por eso se genera perfil local explícito para pruebas. Ninguna warning
se transformó en éxito de prueba física.

## Matriz de aceptación

| Criterio | Estado | Evidencia o condición restante |
|---|---|---|
| Inspección y contratos reales | probado | AUDITORIA.md, fuentes Backend y Compose/ACL |
| Compilar targetesp32 con IDF6.1 | probado | Build principal EXIT0 |
| Arranque NVS sin borrar identidad | probado | Arranque real y reinicios, misma identidad |
| nodeId persistente/MAC/versión | probado | NG-MICRO-DEV/1.0.0 tras cuatro resets; MAC fallback implementado |
| Wi-Fi DHCP | probado | IP253/24 y gateway1 obtenidos del AP |
| Wi-Fi recuperación tras pérdida AP | probado | Ciclo AP realizado por usuario, nueva IP.254 y recuperación automática |
| Registro tras cambio IP | probado | Re-registro HTTP físico al pasar de.253 a.254 |
| JSON registro canónico | probado | Unity y stub |
| Respuesta200 coherente | probado | Unity y transporte HTTP desde placa |
| HTTP400 sin repetición | probado | Unidad y un intento físico en38s |
| Backoff2/4/8/16/max30+jitter | probado | Unity y cronología física frente a503 |
| Upsert real Prisma | bloqueado | Backend no accesible |
| MQTT5/TLS | probado | Host y mbedTLS en placa; mTLS Backend pendiente |
| Heartbeat4s FreeRTOS único | probado | Serie4000ms durante auditorías y errores HTTP |
| MQTT fragmentado/límites/cola | probado | Mensaje>1KiB en placa; límites JSON y cola revisados; saturación pendiente |
| Duplicados | probado | C, admisión NVS física y replay después de reinicios/flasheo |
| Reconexión MQTT | probado | Sesión recuperada y heartbeat único; observador inicial5s insuficiente, corregido a35s |
| TCP500ms, monotónico, cierre | probado | C instrumentado y lwIP físico; plazo con tolerancia de scheduler |
| ALLOWED/refused/timeout y errno | probado | ALLOWED/timeout físicos; refused instrumentado, no RST físico demostrado |
| Rechazo allowlist sin sockets | probado | Unidad/serie/captura para puerto80 del host; IPajena sin captura AP |
| Recon1..8 puertos secuenciales | probado | Recon físico de2 puertos; límites1..8 en Unity |
| Correlación de resultado JSON | probado | MQTT físico y Unity; procesamiento Backend bloqueado |
| Recepción/persistencia de telemetría Backend | bloqueado | No hay consumidor/DTO real en Backend actual |
| Recon despachado por Backend | bloqueado | No emite lista explícita de puertos |
| Transición ACTIVE/INACTIVE real | pendiente | Requiere registro y heartbeat a Backend |
| Cierre EXECUTING al terminar | bloqueado | Heartbeat ACTIVE no libera EXECUTING en código actual |
| Dashboard HU-003 integral | pendiente | No se verificó UI con nodo físico |
| Heap/stack físicos estables | probado |40 ejecuciones, mínimos y límites de alcance arriba |
| Firmware offline | implementado | Sin dependencia runtime de Internet; verificar AP/rutas/tiempo |
| Aislamiento real de Internet | pendiente | LAN privada y host con otra Wi-Fi no lo demuestran |

“Probado” identifica la capa exacta en evidencia; no extiende una prueba host a
placa/Backend. HU-003, HU-009 y HU-010 no se marcan integralmente completadas
hasta completar los ensayos físicos e integración que les correspondan.

## Registro de archivos y decisiones

Todo el incremento queda bajo `firmware/esp32`:

| Archivo/grupo | Cambio |
|---|---|
| README.md | Entrada a auditoría, guía y resultados |
| docs/{AUDITORIA,PRUEBAS,RESULTADOS}.md | Diagnóstico, red, diferencias, procedimientos, matrices/evidencia |
| netguard_micro/CMakeLists.txt | PROJECT_VER1.0.0 |
| netguard_micro/main/{CMakeLists.txt,Kconfig.projbuild,idf_component.yml} | Módulos, provisión PEM local, configuración y dependencias fijadas |
| netguard_micro/{sdkconfig.defaults,dependencies.lock,.gitignore} | Build reproducible y exclusión de secretos/builds |
| main/main.c | app_main/NVS, pruebas opcionales y arranque de tareas |
| main/net_wifi.{c,h} | Se mueve y conserva implementación Wi-Fi anterior desde main.c, API real de IP y eventos |
| main/ng_config.{c,h} | Identidad NVS, versión, allowlist y PEM |
| main/ng_register.{c,h} | HTTP aislado, respuesta y reintentos |
| main/ng_mqtt.{c,h} | MQTT5/TLS, heartbeat y ensamblado/copia a cola |
| main/ng_worker.{c,h} | Validación, dedupNVS, ejecución secuencial y salida |
| components/ng_core/{CMakeLists.txt,ng_core.h,ng_core.c,ng_tcp.c} | Política, JSON, estados, serialización y socket reutilizado |
| tests/{test_core.c,fake_socket.h,run_host.py,test_stub.py} | Unity real y stub HTTP |
| tools/{build.ps1,provision_lite.py,register_stub.py} | Build/provisión local y servicio mínimo separado |
| tools/{mqtt5_wire.py,lab_check.py,device_check.py,capture_serial.py} | Cliente de prueba stdlib, comprobaciones host y físicas |
| tools/{migrate_wifi_config.py,physical_http_check.py,rejection_check.py,reconnect_check.py} | Configuración local y ensayos físicos medidos |
| tools/summarize_evidence.py | Resumen medido de40 ejecuciones,60 probes y heartbeat4000ms |
| tests/check_secrets.py | Verificación de contraseñas locales fuera de archivos visibles para Git |

Los logs/pcap de pruebas están en netguard_micro/tests/out (ignorados), entre ellos
boot-fixed.log, repeated-physical.log, http400.log, http503.log, httprecover.log,
httpreboot.log, mqtt-recovery.log, wifi-recovery-extended.log, rejections.pcapng,
replay.pcapng y resúmenes JSON.
No distribuir el build provisionado ni logs de
configuración del SDK. Una contraseña apareció en un diagnóstico inicial de
Kconfig; el wrapper posterior redacta estos valores y el escáner confirmó que
los secretos locales no están en archivos de firmware visibles para Git.

Estado final de la sesión: firmware1.0.0 Lite permanece cargado en COM9 y el nodo
usa DHCP192.168.50.254. Se cerraron capturas/monitores de prueba y el stub HTTP
temporal, liberando COM9 y3000. No se detuvo ni reconfiguró ningún servicio del
laboratorio. Para repetir registro contra el stub, iniciarlo según PRUEBAS.md y
reiniciar la placa; para Backend real primero resolver broker/contrato/perfil.

Pendientes adicionales: CA negativa en placa, saturación de cola/outbox, pruebas
prolongadas, recon físico de8 puertos y NTP local real. Estas pruebas no se
ejecutaron y no se sustituyen por los éxitos de esta sesión. El motor refused se
probó instrumentado; no se atribuye RST físico al puerto6553 que dio timeout.

No se ejecutó git add/commit. Los archivos .vscode/.devcontainer/.clangd que ya
existían sin seguimiento no se atribuyen al incremento. Los secretos locales,
sdkconfig y binarios permanecen ignorados. El laboratorio tenía cambios ajenos
observados en scripts/init.sh, scripts/enable-hardware.sh y .secrets/.gitkeep;
se conservaron sin intervención. No se modificó ningún archivo Backend/Frontend.

Decisiones: contrato Backend como perfil principal; Lite sólo para transporte;
recon sin puertos se rechaza; refused se conserva como diagnóstico junto a BLOCKED;
sin evaluación PASS/FAIL ni cierre artificial por registro. La deduplicación
es acotada a16 IDs y la salida no persiste tras pérdida eléctrica, como se explica
en PRUEBAS.md. Estos límites requieren seguimiento, no ampliaciones fuera del MVP.
