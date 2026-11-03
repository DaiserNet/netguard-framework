# Guía reproducible de firmware ESP32

## Proyecto y herramientas

Abrir en VS Code `netguard-framework/firmware/esp32/netguard_micro`, no la carpeta
del laboratorio. Usar la extensión ESP-IDF con la instalación existente
`D:\esp\v6.1\esp-idf`, ESP-IDF 6.1.0, target **esp32**. No seleccionar ESP32-S3
sin cambiar deliberadamente de placa y configuración. El puerto configurado y
confirmado por el usuario es **COM9**. Cerrar monitores serie antes de flashear.

Todos los comandos siguientes parten de `firmware/esp32/netguard_micro`.

```powershell
# Terminal ESP-IDF de VS Code
idf.py menuconfig
# NetGuard Configuration: guardar SSID y contraseña WPA2 del AP local
idf.py build
idf.py -p COM9 flash monitor
# Salir del monitor: Ctrl+]
```

La versión se fija en `CMakeLists.txt` como PROJECT_VER=1.0.0 y se obtiene de
`esp_app_get_description()`. No se toman versiones del JSON de comando.
Las dependencias MQTT y cJSON se fijan en `main/idf_component.yml` y
`dependencies.lock`; en IDF 6.1 son componentes administrados, como muestran los
ejemplos locales `examples/protocols/mqtt5` y `http_server/restful_server`.
La descarga inicial necesita acceso al registro. Para compilar después sin
Internet, conservar `managed_components`, `.cache`, lock y toolchain instalados.
En ejecución no se necesitan servicios de Internet.

En esta PC también se proporciona un wrapper que carga las rutas instaladas sin
cambiar la instalación global:

```powershell
.\tools\build.ps1
# Si la ruta Windows supera límites de herramientas, usar -BuildDir con una
# carpeta corta de trabajo que tenga permisos de escritura.
# -IdfPath y -ToolsPath permiten indicar otra instalación de la misma versión.
```

No versionar sdkconfig, sdkconfig.local.*, .cache, build ni secrets. La clave
del nodo y la contraseña quedan embebidas en su binario: este incremento no
implementa cifrado flash/NVS ni distribución oficial de secretos.
El wrapper oculta contraseñas en stdout. ESP-IDF puede generar logs locales con
valores de configuración: no publicar build/log ni binarios provisionados.
No guardar credenciales como defaults en Kconfig. Si eso ocurrió, el auxiliar
`tools/migrate_wifi_config.py` traslada sólo esos valores al sdkconfig ignorado y
vacía los defaults, sin imprimirlos; no sustituye menuconfig como flujo normal.

## AP y rutas físicas

1. Router dedicado sin WAN, LAN 192.168.50.1/24, SSID 2.4 GHz WPA2. La guía del
   laboratorio propone NG-LAB-DEV, pero usar el SSID real configurado. DHCP del
   router, por ejemplo 192.168.50.100–199; evitar otro DHCP en el mismo cable.
2. PC por Ethernet LAN a 192.168.50.10/24; evitar gateway predeterminado en esa
   NIC. Desactivar aislamiento de clientes/guest en el AP para permitir PC↔ESP32.
3. ESP32 opera como STA y toma IP por DHCP. El registro usa esa IP desde
   esp_netif, nunca un ejemplo fijo. Comprobar prefijo, gateway y rutas del AP.
4. ESP32 → PC: HTTP 3000 (stub o Backend), TLS MQTT 8883 y objetivo TCP 8088.
   El Compose ya publica 8883 y 8088 en la NIC de laboratorio. No usar nombres
   Docker `emqx`/`tcp-target` ni localhost desde la placa.
5. Verificar los accesos desde la placa; un éxito desde Windows no demuestra
   que el firewall/WSL permitan entrada desde Wi-Fi. No se cambian reglas de
   firewall automáticamente. Si se requiere una regla, el administrador debe
   limitarla a NIC/subred y puerto del laboratorio.

Una PC conectada además a otra Wi-Fi puede tener salida/NAT. Revisar router sin
WAN, ausencia de ICS/bridges/rutas de salida y servicios locales para declarar
aislamiento. Lite no demuestra segmentación ni bloqueo de firewall. No cambiar
OPNsense ni usar redes externas como objetivo.

## Primero: lógica sin placa ni Backend

Después de resolver las dependencias con `idf.py build`:

```powershell
python tests/run_host.py
python -m unittest discover -s tests -p test_stub.py -v
python tests/check_secrets.py
```

El primer comando compila **el C real** ng_core.c y ng_tcp.c con GCC host y Unity
incluido en ESP-IDF. Las llamadas de sockets se instrumentan: se verifican cierre,
timeout/refused y cero creación de sockets para destinos rechazados. No son
pruebas Wi-Fi/lwIP físicas. El segundo arranca temporalmente un servidor loopback,
verifica HTTP 200/400/503 y upsert en memoria, y lo cierra al terminar. La política
real de reintentos HTTP del firmware también está cubierta en Unity.

Con `NG_RUN_UNITY=y`, las pruebas puras se ejecutan también en el arranque ESP32
antes de iniciar red; las pruebas con sockets instrumentados sólo son host.

## Servicios existentes: verificación desde PC

```powershell
docker ps
C:\Python312\python.exe tools/lab_check.py
```

Usar Python 3.12 en este laboratorio: se observó que Python 3.14 rechaza su CA
por ausencia de extensión keyUsage bajo su política X.509 más estricta. El script
mantiene `CERT_REQUIRED` y validación hostname/SAN; no usa contextos TLS inseguros.
La corrección de la CA corresponde al responsable del laboratorio y no se aplica
aquí. ESP-IDF/mbedTLS debe verificarse además en placa.

El script usa únicamente 192.168.50.10:8088, :6553 y :8883. Verifica CA/SAN,
MQTT5 y QoS1 con credenciales físicas de desarrollo, sin mostrarlas. No usa
clientId NG-MICRO-DEV para no expulsar la placa. Emite un heartbeat marcado
HOST_TRANSPORT_CHECK y confirma que el namespace Backend está denegado en Lite.
No ejecutarlo a la vez que se mide el heartbeat físico.

El puerto 6553 no está publicado por Docker. Desde esta PC se observó **timeout**,
no refused. Desde los simuladores, tcp-target:6553 puede devolver RST. No afirmar
equivalencia entre ambas rutas. No provocar timeout apuntando a una IP arbitraria.

## Pruebas físicas sin Backend

El perfil Lite cambia sólo los topics; los comandos siguen el sobre RUN_AUDIT del
Backend. Los simuladores existentes usan otro JSON y no son el ESP32.

```powershell
# 1. Guardar SSID/clave reales en sdkconfig con menuconfig.
# 2. Perfil local ignorado; preserva Wi-Fi y copia sólo la CA pública.
python tools/provision_lite.py --direct --unity
# 3. Compilar el perfil local. No imprime ni versiona contraseñas.
idf.py -B build-lite -D SDKCONFIG=sdkconfig.local.lite build
# 4. Otra terminal: stub HTTP en la NIC autorizada (no iniciar si Backend usa 3000).
python tools/register_stub.py --bind 192.168.50.10 --port 3000
# 5. Flashear usando el mismo build y el mismo SDKCONFIG.
idf.py -B build-lite -D SDKCONFIG=sdkconfig.local.lite -p COM9 flash monitor
# 6. Otra terminal, después de ver registro y MQTT conectado:
C:\Python312\python.exe tools/device_check.py
# Repeticiones para revisar memoria/stack en el monitor:
C:\Python312\python.exe tools/device_check.py --repeat 50
# Con el monitor serie cerrado, ejecutar errores HTTP/reinicio reales:
D:\Espressif\tools\python\v6.1\venv\Scripts\python.exe tools/physical_http_check.py
# Captura coordinada de rechazos/fragmentación (adaptar NIC/IP si cambian):
C:\Python312\python.exe tools/rejection_check.py --node-ip 192.168.50.254 --interface 9
```

Alternativa al comando de compilación en esta máquina:

```powershell
.\tools\build.ps1 -BuildDir build-lite -IdfArgs @('-D','SDKCONFIG=sdkconfig.local.lite','build')
```

El perfil utiliza NG-MICRO-DEV/ng-micro-dev de desarrollo, su propia contraseña
desde .env del laboratorio, allowlist exacta 192.168.50.10 y puertos 8088,6553.
No copia .env ni claves de CA. No sobrescribe una CA diferente ya provisionada.
Genera una hora UNIX inicial desde el reloj local de PC: regenerar el perfil
cerca del flasheo y comprobar que ese reloj sea correcto. Alternativamente usar
NG_NTP_SERVER con un servidor NTP LAN **real**; el Compose no proporciona NTP.
No asumir que 192.168.50.1 lo es. No omitir comprobación de fechas TLS.

La identidad se guarda en NVS la primera vez. Si la placa ya tiene otro nodeId,
cambiar menuconfig no lo reemplaza. Proveer credenciales/ACL para esa identidad
o hacer una reprovisión deliberada con respaldo; no se borra NVS automáticamente.
No compartir NG-MICRO-DEV entre varias placas.
El stub tiene /stub/control para cambiar escenarios durante pruebas. El auxiliar
physical_http_check.py reinicia COM9 cuatro veces, guarda logs en tests/out y
restaura modo ok; usar exclusivamente contra el stub, nunca Backend.
capture_serial.py permite capturas acotadas. rejection_check.py acepta --interface
y --node-ip: en esta sesión Ethernet9 y DHCP.253 inicial, .254 tras ciclo AP.
Comprobarlos con dumpcap -D y el monitor antes de repetir. --replay reutiliza la
ejecución guardada para verificar NVS después de reinicios; conserva pcap propio.

Con --direct el arranque prueba primero TCP desde una tarea FreeRTOS y sólo
después inicia MQTT. No se espera un comando para esa prueba directa. Desactivar
NG_TCP_SELF_TEST después de la validación inicial para evitar sondas en cada boot.

Verificaciones y evidencia que hay que guardar:

| Escenario | Procedimiento | Resultado esperado/evidencia |
|---|---|---|
| Arranque/reinicio | Reset dos veces, mismo perfil | Mismo nodeId y registeredAt del stub, updatedAt cambia |
| Registro correcto | GET http://192.168.50.10:3000/stub/stats desde PC | Cuatro campos en requests, IP de DHCP y HTTP 200 validado |
| HTTP 400 | Reiniciar stub con --mode 400 y resetear placa | Un intento para esos datos; contador estable >35 s |
| 503/backoff | --fail-first 4 o --mode 503 | Logs 2,4,8,16 y hasta30 s con jitter; recuperación |
| Backend ausente | Detener stub y resetear placa | Backoff, sin bloquear MQTT/heartbeat |
| Respuesta incorrecta | --mode malformed | Error permanente, sin aceptar cuerpo incompleto |
| TCP directo | NG_TCP_SELF_TEST=y | NG_DIRECT ALLOWED en8088; diagnóstico en6553 |
| MQTT y heartbeat | device_check.py | Tres intervalos cercanos a4 s, QoS1 |
| TCP y recon | device_check.py | Resultado por puerto y executionId correcto |
| Inválidos/duplicados | Final de device_check.py | Logs de rechazo/duplicado, ninguna nueva línea NG_TCP |
| Cero tráfico rechazado | Captura autorizada en NIC/AP por IP ESP32 | Sin SYN a192.168.50.11 ni puertos rechazados; no inferir sólo de ausencia de resultado |
| Wi-Fi recuperación | Apagar/restaurar AP | Reconecta, una sola secuencia heartbeat, sin reejecutar duplicados |
| TLS negativo | CA pública incorrecta en build separado | Error verificación, sin heartbeat; restaurar CA correcta |
| Recon límite | Publicar parameters.ports vacío, >8 o puerto80 | Rechazo completo antes de cualquier socket |
| Memoria/stack | Repetir50 veces TCP+recon | Registrar heap, min_heap, stack_free del worker y heartbeat; sin tendencia descendente |

No ejecutar device_check.py si no existe una placa provisionada: falla, no simula
una placa para hacer pasar pruebas. La herramienta no certifica ausencia de
tráfico ni deduplicación física por sí sola; conservar captura/serie y reinicio.

## Después: integración con Backend real

1. Detener el stub. Verificar `GET http://192.168.50.10:3000/api/v1/health` desde
   la LAN. Backend usa HOST=127.0.0.1 por defecto: su responsable debe exponerlo
   sólo en la NIC autorizada. No se modifica Backend en este incremento.
2. Confirmar con su responsable el broker que usará. El broker Lite **deniega**
   `netguard/nodes/...` y no puede integrar directamente los topics actuales de
   Backend. Usar su broker mTLS y ACL existentes, provisionando CA pública,
   certificado cliente y clave del **nodo**, username y CN iguales al nodeId.
3. En otro perfil local: NG_LAB_TOPICS=n, URL LAN del registro, MQTT_URI mqtts://
   con IP/hostname incluido en SAN, credenciales propias y hora válida.
   Guardar sólo esos PEM en secrets/{ca.pem,node.crt,node.key}. No usar claves CA.
4. Build/flash del perfil Backend. Confirmar log de registro HTTP y
   `GET /api/v1/nodes/{nodeId}`: ACTIVE, IP/firmware/segmento correctos. Reiniciar
   y confirmar un registro, mismo createdAt/registeredAt. Cambiar reserva DHCP
   sólo en laboratorio, reconectar y comprobar nuevo ip/updatedAt.
5. Observar heartbeats en `netguard/nodes/{nodeId}/heartbeat`, QoS1, 4 s.
   Desconectar placa >20 s: cron5 s y umbral15 s deben llevar a INACTIVE;
   restaurar y comprobar ACTIVE si no estaba EXECUTING/ERROR.
6. Operador crea/ejecuta un caso CONNECTIVITY TCP al activo192.168.50.10:8088
   usando los endpoints/roles reales. La orden debe llegar por `/command`.
   Comparar executionId/testCaseId/auditId/nodeId/targetId del resultado en
   `/telemetry`. La captura de broker no demuestra persistencia en Prisma.
7. **Bloqueo conocido:** Backend no tiene consumidor de telemetría ni lista de
   puertos recon en su despachador. No declarar recepción procesada/persistida,
   cierre EXECUTING ni HU-010 integral. Requiere contrato y consumidor acordados.
8. Frontend debe mostrar IP/versión/segmento, ACTIVE/INACTIVE y la actualización
   tras upsert. Confirmar desde dashboard; sin esta evidencia HU-003 integral
   permanece pendiente. Diagnóstico refused no debe rotularse como firewall
   demostrado; ALLOWED/BLOCKED son observaciones de la HU, no evaluación PASS/FAIL.

## Arquitectura y límites de este incremento

- main: NVS sin borrado automático, configuración, Wi-Fi y tareas de servicios.
- net_wifi: eventos STA/IP, DHCP y consulta esp_netif. Sin HTTP en callbacks.
- ng_config: identidad persistente/MAC, versión compilada, policy y PEM locales.
- ng_register: tarea HTTP dedicada, buffer2KiB, cliente liberado en cada intento.
- ng_mqtt: MQTT5/TLS, ensamblado máximo2KiB, copia a cola de4 mensajes, QoS1 y
  retain=false; una tarea heartbeat con vTaskDelayUntil(4s). No ejecuta TCP.
- ng_worker: parseo/validación completa, dedupNVS antes de tráfico, worker único,
  secuencial, resultado pendiente máximo1 mientras no se pueda encolar salida.
- ng_core: JSON acotado a profundidad8, policy, reintentos, correlación y TCP
  no bloqueante con select/SO_ERROR y reloj monotónico. Socket cerrado siempre.

Recon son como máximo8 conexiones secuenciales a una sola IPv4 y una lista
explícita de puertos. CONNECTIVITY mapea TCP_CONNECT; RECONNAISSANCE mapea
LIMITED_RECON. Las etiquetas TCP_CONNECT/LIMITED_RECON no sustituyen los enums
del comando Backend. No hay escaneos CIDR, DNS de objetivos, UDP, OTA ni shell.

El JSON publicado usa schemaVersion=firmware-provisional-1, correlaciones del
comando, vector Backend, operation, status COMPLETED y array ports con
port/observed/diagnostic/errno/latencyUs. Es una extensión propuesta: el Backend
actual no define su consumidor. ERROR de socket se conserva como ERROR;
refused/reset/timeout son BLOCKED por la HU, sin afirmar causa de firewall.
No se inventa evaluación expectedResult ni PASS/FAIL.

Dedup guarda16 executionId recientes, persiste antes de abrir socket y evita
reejecución tras reboot de esos IDs. Tras16 ejecuciones puede haber expulsión;
no es protección ilimitada de replay. Un corte después de admisión puede perder
el resultado; duplicados se descartan sin reemitir resultados. No hay outbox
persistente: MQTT retiene en RAM hasta ACK o expiración y registra expiraciones.
No hay garantía exactly-once ni recuperación de resultados tras corte eléctrico.
La cola llena rechaza sin socket y registra el rechazo; el Backend no recibe
todavía un ACK/error de comando definido. Las credenciales oficiales y de
desarrollo deben seguir separadas.
