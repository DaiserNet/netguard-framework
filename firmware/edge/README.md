# NG-Edge — EDGE-10

Agente Go 0.10.0 para Orange Pi Zero 3 / Linux ARM64. Incluye configuración,
versión, logs, MQTT 5/TLS, identidad persistente, registro HTTP y heartbeat.
Con ejecución habilitada implementa validación/autorización/deduplicación de
comandos, cola acotada, TCP_CONNECT, TCP_PORT_CHECK, LIMITED_RECON, DNS_CHECK
(registros A) y TLS_CHECK con verificación estricta.
EDGE-09 añade captura PCAP local optativa antes de cada vector autorizado,
mediante tcpdump/libpcap, limitada a 10 s y 5 MiB.
Véase [configuración y pruebas EDGE-09](EDGE-09.md).
EDGE-10 añade SHA-256 y entrega HTTPS/JWT con confirmación verificada;
[configuración, contrato de main y pruebas](EDGE-10.md).
La [revisión de compatibilidad EDGE-04–09](MAIN-COMPATIBILITY.md) documenta los
flujos comprobados, correcciones y la reserva de despacho pendiente en main.

`config.execution.example.json` y `policy.example.json` son plantillas sin secretos.
Sin `execution.enabled` se conserva el funcionamiento de presencia y transporte.
EDGE-11 a EDGE-14 siguen pendientes, salvo la base de ejecución/cancelación
necesaria para estos vectores.

## Componentes

| Archivo o paquete | Responsabilidad |
| --- | --- |
| `go.mod`, `go.sum` | Módulo `netguard/edge`, Go 1.27.4, Paho v0.23.0 y dependencias fijadas/verificables. |
| `main.go` | CLI, códigos de salida, contexto por señales y conexión entre paquetes. |
| `internal/config` | JSON local acotado, validación y perfiles MQTT `lite`/`backend`. Rutas relativas al JSON. |
| `internal/logging` | `log/slog` JSON o texto, nivel configurable y atributo `component=ng-edge`. |
| `internal/version` | Versión 0.10.0, revisión opcional, Go y OS/arquitectura del binario. |
| `internal/agent` | Ciclo de vida, interfaz `Transport`, presencia y conexión con el ejecutor optativo. |
| `internal/commands` | Contrato Edge, inventario local y validación de alcance antes de abrir sockets. |
| `internal/executor` | Cola acotada, deduplicación, ejecución única y eventos correlacionados. |
| `internal/upload` | SHA-256 del PCAP cerrado, carga multipart HTTPS/JWT y comprobación del recibo. |
| `internal/capture` | Captura PCAP local, BPF por IP/protocolo/puertos, límites y cierre del helper. |
| `internal/vectors` | TCP, reconocimiento, DNS A explícito y TLS con CA/hostname verificados. |
| `config.execution.example.json`, `policy.example.json` | Ejemplos sin secretos de ejecución e inventario autorizado. |
| `tools/check.sh` | Verificación Linux y compilación AMD64/ARM64 reproducibles. |
| `internal/mqtt/settings.go` | Topics propios, carga acotada de CA/secretos, TLS >=1.2 y mTLS opcional/requerido por perfil. |
| `internal/mqtt/client.go` | Autopaho, reconexión, SUBACK/PUBACK, estado protegido y recepción acotada. |
| `internal/config/presence.go` | `PresenceConfig`: identidad provisionada, interfaz, segmento y endpoint HTTP(S). |
| `internal/presence/identity.go` | `EnsureIdentity`: creación atómica sin reemplazo, persistencia y rechazo de corrupción/discordancia. |
| `internal/presence/network.go` | IPv4 de una interfaz explícita activa, sin rutas nuevas ni consultas a Internet. |
| `internal/presence/registration.go` | `Registration`/`Node`, interfaz `HTTPDoer`, `Registrar`: POST, respuesta y reintentos cancelables. |
| `internal/presence/heartbeat.go` | `Heartbeat`, interfaz `Publisher`, `Runner`: registro confirmado antes del primer heartbeat. |
| `config.presence.example.json` | Configuración HTTP independiente sin secretos; no inicia servicios. |
| `tools/prepare-presence-lite.ps1` | Deriva configuraciones locales Windows/Orange Pi de los archivos MQTT existentes. |
| `tools/test-presence-lite.ps1` | Coordina fixture HTTP, EMQX real y observador independiente. |
| `internal/presence/*_test.go` | Tests independientes y opt-in; receptor manual solo dentro del ejecutable de pruebas. |
| `config.example.json` | Ejemplo sin credenciales ni direcciones de servicios futuros. |
| `config.mqtt.lite.example.json` | Configuración Lite sin credenciales, con IP real del host de laboratorio. |
| `tools/check.ps1` | Tests/build/vet, agente/peer Windows, agente/tests ARM64 y SHA-256. Restaura las variables de entorno. |
| `tools/prepare-lite.ps1` | Material local ignorado y protegido; reutiliza la credencial/CA existente de Lite sin imprimirla. |
| `cmd/lite-peer` | Observador Go para pruebas de recepción/publicación/ACL con Lite, sin Backend ni Python. |
| `main_test.go` y `*_test.go` | CLI, límites/errores de configuración, logs y ciclo de vida. |

`config.Config` contiene `LogLevel`, `LogFormat`, `MQTT`, `Presence` y `Execution` opcionales.
Los IDs provisionados de MQTT y presencia deben coincidir. `agent.Options`
selecciona presencia normal, prueba MQTT o registro independiente.
`version.Info` describe el binario ejecutado,
no la máquina donde fue compilado. `logging.New` recibe su destino como `io.Writer`
y `agent.Run` recibe su contexto y logger; las pruebas los sustituyen sin servicios.

## Configuración y CLI

Sin `--config` se usan `info` y `json`. Una ruta explícita inexistente es un
error. Se acepta un objeto JSON de hasta 8192 bytes con estos campos opcionales:

```json
{"logLevel":"info","logFormat":"json"}
```

- `logLevel`: `debug`, `info`, `warn` o `error`.
- `logFormat`: `json` o `text`.
- Se rechazan campos desconocidos/duplicados, valores nulos, tipos incorrectos,
  datos extra y JSON incompleto. Los errores no muestran valores de configuración.
- El bloque opcional `mqtt` está deshabilitado si se omite. Sus campos incluyen
  `enabled`, `profile`, `brokerURL`, `nodeId`, `clientId`, `username`,
  `passwordFile`, `caFile`, `clientCertFile` y `clientKeyFile`. No acepta
  contraseñas inline ni desactivar verificación TLS. Backend exige mTLS con CN
  igual a nodeId/username. Véase la guía para los contratos reales de cada perfil.
- El bloque opcional `execution` contiene `enabled`, `policyFile`, `caFile` y
  `queueCapacity`, `capture` y `upload` optativos. Requiere MQTT con perfil `backend`; consultar esta sección y la guía EDGE-09.
- El archivo se abre solo para lectura y se cierra al terminar. No se recarga
  automáticamente. El archivo explícito debe ser regular.

```text
ng-edge --help
ng-edge --version
ng-edge --config=config.example.json --check-config
ng-edge --config=config.example.json --run-for=2s
ng-edge --config=config.example.json
ng-edge --config=config.mqtt.windows.local.json --mqtt-probe
ng-edge --config=config.presence.http.orange.local.json --init-identity
ng-edge --config=config.presence.http.orange.local.json --register-only --run-for=30s
ng-edge --config=config.presence.orange.local.json --run-for=14s
```

`--version` no carga la configuración. `--check-config` imprime
`configuration OK` y sale sin iniciar el agente; con MQTT habilitado también
valida CA/archivos locales sin abrir sockets. `--mqtt-probe` es una publicación
diagnóstica única, solo en Lite, con espera máxima de 15 s. `--run-for=0` es el valor
predeterminado y espera hasta Ctrl+C o SIGTERM; una duración positiva permite
una prueba corta. No es una periodicidad de heartbeat.

`--init-identity` crea/comprueba el ID sin red. `--register-only` hace únicamente
HTTP y sale tras confirmar el registro; plazo agotado sin registro devuelve 1
(`REGISTRATION_NOT_CONFIRMED`). El modo normal de presencia requiere MQTT.
El probe EDGE-02 se usa con su configuración MQTT sin presencia habilitada.

## Presencia y contratos confirmados

`presence` contiene `enabled`, `nodeId`, `identityFile`, `interfaceName`,
`logicalSegment` y `registerURL`. Véase el ejemplo y la guía. La configuración
no se recarga automáticamente. No se genera una identidad no autorizada por el
broker. Primera creación: directorio 0700, temporal 0600, sync y hard link sin
reemplazo (requiere filesystem con hard links); después sync del directorio
Linux. Archivo corrupto, symlink, permisos públicos Linux o ID distinto:
error sin regenerar. La ruta Orange Pi queda fuera de cada despliegue.

`Registrar` admite sustituir HTTP, IP, espera y jitter en tests. Consulta una
interfaz explícita activa con una sola IPv4 utilizable. Interfaz inexistente o
múltiples IPv4 son errores permanentes; caída/sin IPv4 permite reintentar.
Relee IP antes de cada intento y de cada heartbeat. Si la interfaz cambia de IP
o pierde temporalmente su dirección, recupera y actualiza el mismo registro mediante el
Registrar, conservando backoff y clasificación de errores.

POST `/api/v1/nodes/register`, HTTP 200, sin JWT de operador. Envía `nodeId`,
`firmwareVersion`, `ipAddress`, `logicalSegment`, `nodeType=ORANGE_PI`,
`architecture` y capabilities implementadas cuando la ejecución está habilitada;
sin ella se conserva `capabilities=[]`. Backend hace upsert por PK `nodeId`.

HTTP: una petición activa, timeout 5 s, respuesta máxima 16 KiB, sin proxy ni
redirecciones. Comprueba identidad/IP/versión/segmento/tipo/arquitectura/ACTIVE,
capabilities y timestamps de servidor. HTTP 400 y rechazos permanentes terminan
sin bucle. Red, 408, 429 y 5xx usan bases 2/4/8/16/30 s, jitter ±20%, máximo
efectivo 30 s. Verificación TLS fallida es permanente; HTTPS verifica normalmente
CA/hostname y TLS >=1.2. Cierra cada body y conexiones idle; espera cancelable.

`Runner` registra antes de publicar. Heartbeat inmediato y luego 4 s después
de cada intento completado, QoS 1, retain=false. Backend usa
`netguard/nodes/{nodeId}/heartbeat`; Lite, `netguard/v1/nodes/{nodeId}/heartbeat`.
Payload del DTO/schema real: `nodeId`, `status=ACTIVE`, `firmwareVersion`,
`uptimeMs`. Omite `timestamp` opcional: uptime usa reloj monotónico y Backend
registra su propia hora. Un fallo de publicación deja diagnóstico incierto;
el siguiente ciclo intenta un heartbeat nuevo, sin cola de mensajes atrasados.
Un PUBACK por sí solo no demuestra recepción/persistencia en Backend.

Salida 0: operación correcta o cierre solicitado. Salida 2: argumentos o
configuración inválidos. Salida 1: fallo informativo, TLS/MQTT o cierre incompleto.
Los logs operativos van a stdout; los errores previos al arranque van a stderr.
`agent_started` y `agent_stopped` son INFO: se suprimen con nivel WARN/ERROR.

## Concurrencia, recursos y alcance

Sin MQTT el proceso espera `ctx.Done()`. Con MQTT, autopaho gestiona sus
goroutines/socket TLS y una goroutine del adaptador restaura la suscripción.
El callback de conexión comunica eventos por un canal de capacidad 1 y no
bloquea. Un mutex protege generación/estado para no aplicar un SUBACK de una
conexión anterior. La entrada tiene capacidad 8 y payload máximo 16 KiB;
overflow y envelopes con topic/QoS/retain incorrectos se descartan con diagnóstico.
Con ejecución habilitada, el consumidor valida estos bytes y los entrega a una
cola acotada con una ejecución activa. El overflow tiene un canal adicional
acotado para rechazos correlacionados; no constituye almacenamiento durable.

`Publish` permite solo topics propios, QoS 1 y retain=false, una llamada activa
a la vez y timeout de 5 s. Exige SUBACK exactamente QoS 1 antes de publicar y
comprueba PUBACK; una publicación sin confirmación permanece técnicamente
incierta. No se usa `PublishViaQueue` ni almacenamiento persistente (EDGE-11).
Sesiones limpias, sin replay persistente entre conexiones/reinicios.

La reconexión temporal usa backoff con jitter y máximo 30 s. Rechazos permanentes
de verificación TLS o CONNACK se registran con códigos seguros y terminan el
proceso; no se imprimen credenciales, contenido de mensajes o errores remotos
arbitrarios. Solo se registran tamaño, topic y SHA-256 del payload recibido.
La conexión usa directamente la interfaz/ruta que resuelve Linux/Windows para
el broker configurado; no reutiliza proxies de la conexión a Internet.

`signal.NotifyContext` cancela el transporte al recibir Ctrl+C/SIGTERM. Se
espera el gestor autopaho y la goroutine de suscripción con presupuesto de
cierre de 5 s. Archivos locales se cierran tras lectura; contextos/temporizadores
se cancelan. El ejecutor también se cancela y se espera antes de cerrar el transporte.
No se agregó servicio systemd ni métricas de estabilidad.

Con presencia se añade una goroutine para `Runner`, que comunica su error y
finalización mediante un canal cerrado. El contexto común cancela HTTP, esperas
y MQTT. Al cerrar se cancela y espera presencia, después el transporte; ambos
comparten el presupuesto de 5 s. El ejecutor de vectores comparte ese contexto y presupuesto de cierre.

Los logs indican `scope=EDGE-10` y `networking_enabled` según configuración.
La confirmación HTTP produce `node_registered`; `heartbeat_sent` significa
PUBACK aceptado. La BD real y las transiciones ACTIVE/INACTIVE requieren su
validación separada. Solo se anuncian capabilities implementadas cuando la ejecución está habilitada.

El binario ARM64 se genera con `CGO_ENABLED=0` y `GOARM64=v8.0`. No requiere
Go, compilador C ni Internet en Orange Pi para ejecutarse. La captura optativa
requiere tcpdump/libpcap del sistema y permisos mínimos en el helper.
El agente conserva `CGO_ENABLED=0` para ARM64.

Referencia de la API utilizada: [Eclipse Paho/autopaho v0.23.0](https://pkg.go.dev/github.com/eclipse/paho.golang@v0.23.0/autopaho).
