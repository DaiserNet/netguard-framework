# NG-Edge — EDGE-02

Agente Go 0.2.0 para Orange Pi Zero 3 / Linux ARM64. Incluye configuración,
versión, logs y transporte MQTT 5/TLS opcional con Eclipse Paho/autopaho.
Registro, identidad persistente, heartbeat, ejecución de vectores, PCAP y
systemd pertenecen a historias posteriores y no están implementados.

La guía reproducible de Windows, SSH/SCP y Orange Pi está en
[guía EDGE-02](../../docs/edge-02-mqtt-testing.md). La guía/evidencia EDGE-01 conserva el
alcance histórico de la versión 0.1.0. El estado entre sesiones se mantiene en
[docs/ng-edge-progress.md](../../docs/ng-edge-progress.md). El registro detallado
personal `docs/edge-development-progress.md` puede existir localmente y está
excluido por la configuración local de Git del usuario.

## Componentes

| Archivo o paquete | Responsabilidad |
| --- | --- |
| `go.mod`, `go.sum` | Módulo `netguard/edge`, Go 1.27.4, Paho v0.23.0 y dependencias fijadas/verificables. |
| `main.go` | CLI, códigos de salida, contexto por señales y conexión entre paquetes. |
| `internal/config` | JSON local acotado, validación y perfiles MQTT `lite`/`backend`. Rutas relativas al JSON. |
| `internal/logging` | `log/slog` JSON o texto, nivel configurable y atributo `component=ng-edge`. |
| `internal/version` | Versión 0.2.0, revisión opcional, Go y OS/arquitectura del binario. |
| `internal/agent` | Ciclo de vida, interfaz `Transport`, recepción de metadatos y prueba diagnóstica Lite explícita. |
| `internal/mqtt/settings.go` | Topics propios, carga acotada de CA/secretos, TLS >=1.2 y mTLS opcional/requerido por perfil. |
| `internal/mqtt/client.go` | Autopaho, reconexión, SUBACK/PUBACK, estado protegido y recepción acotada. |
| `config.example.json` | Ejemplo sin credenciales ni direcciones de servicios futuros. |
| `config.mqtt.lite.example.json` | Configuración Lite sin credenciales, con IP real del host de laboratorio. |
| `tools/check.ps1` | Tests/build/vet, agente/peer Windows, agente/tests ARM64 y SHA-256. Restaura las variables de entorno. |
| `tools/prepare-lite.ps1` | Material local ignorado y protegido; reutiliza la credencial/CA existente de Lite sin imprimirla. |
| `cmd/lite-peer` | Observador Go para pruebas de recepción/publicación/ACL con Lite, sin Backend ni Python. |
| `main_test.go` y `*_test.go` | CLI, límites/errores de configuración, logs y ciclo de vida. |

`config.Config` contiene `LogLevel`, `LogFormat` y `MQTT` opcional. El bloque
MQTT contiene identificadores explícitos del laboratorio; la identidad
persistente se añadirá en EDGE-03. `version.Info` describe el binario ejecutado,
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
- El archivo se abre solo para lectura y se cierra al terminar. No se recarga
  automáticamente. El archivo explícito debe ser regular.

```text
ng-edge --help
ng-edge --version
ng-edge --config=config.example.json --check-config
ng-edge --config=config.example.json --run-for=2s
ng-edge --config=config.example.json
ng-edge --config=config.mqtt.windows.local.json --mqtt-probe
```

`--version` no carga la configuración. `--check-config` imprime
`configuration OK` y sale sin iniciar el agente; con MQTT habilitado también
valida CA/archivos locales sin abrir sockets. `--mqtt-probe` es una publicación
diagnóstica única, solo en Lite, con espera máxima de 15 s. `--run-for=0` es el valor
predeterminado y espera hasta Ctrl+C o SIGTERM; una duración positiva permite
una prueba corta. No es una periodicidad de heartbeat.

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
Estos bytes no se ejecutan y todavía no constituyen una cola fiable de comandos.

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
se cancelan. No se agregó ejecutor, servicio systemd o métricas de estabilidad.

Los logs indican `scope=EDGE-02` y `networking_enabled` según configuración.
Una conexión o un PUBACK no registra el nodo ni lo declara ACTIVE en Backend.
No se anuncian capabilities futuras como disponibles.

El binario ARM64 se genera con `CGO_ENABLED=0` y `GOARM64=v8.0`. No requiere
Go, libpcap, compilador C ni Internet en Orange Pi para ejecutarse. La estrategia
de compilación cambiará cuando EDGE-09 incorpore libpcap; no se instala nada ahora.

Referencia de la API utilizada: [Eclipse Paho/autopaho v0.23.0](https://pkg.go.dev/github.com/eclipse/paho.golang@v0.23.0/autopaho).
