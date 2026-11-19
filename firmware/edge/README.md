# NG-Edge — EDGE-01

Agente Go 0.1.0 para Orange Pi Zero 3 / Linux ARM64. Esta entrega inicializa
el proceso, configuración, versión y logs. MQTT, registro, heartbeat, vectores,
PCAP y systemd pertenecen a historias posteriores y todavía no están implementados.

La guía reproducible de Windows, SSH/SCP y Orange Pi está en
[EDGE-01-PRUEBAS.md](EDGE-01-PRUEBAS.md). El estado entre sesiones se mantiene en
[docs/edge-development-progress.md](../../docs/edge-development-progress.md).

## Componentes

| Archivo o paquete | Responsabilidad |
| --- | --- |
| `go.mod` | Módulo independiente `netguard/edge`, Go 1.27.4. Solo biblioteca estándar; no se necesita `go.sum`. |
| `main.go` | CLI, códigos de salida, contexto por señales y conexión entre paquetes. |
| `internal/config` | Valores predeterminados, JSON local y validación. |
| `internal/logging` | `log/slog` JSON o texto, nivel configurable y atributo `component=ng-edge`. |
| `internal/version` | Versión 0.1.0, revisión opcional, Go y OS/arquitectura del binario. |
| `internal/agent` | Log de arranque, espera de cancelación y log de cierre. |
| `config.example.json` | Ejemplo sin credenciales ni direcciones de servicios futuros. |
| `tools/check.ps1` | Tests, build, vet, binarios Windows/AMD64 y Linux/ARM64 y SHA-256. Restaura las variables de entorno. |
| `main_test.go` y `*_test.go` | CLI, límites/errores de configuración, logs y ciclo de vida. |

`config.Config` contiene únicamente `LogLevel` y `LogFormat`; la identidad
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
- El archivo se abre solo para lectura y se cierra al terminar. No se recarga
  automáticamente. El archivo explícito debe ser regular.

```text
ng-edge --help
ng-edge --version
ng-edge --config=config.example.json --check-config
ng-edge --config=config.example.json --run-for=2s
ng-edge --config=config.example.json
```

`--version` no carga la configuración. `--check-config` imprime
`configuration OK` y sale sin iniciar el agente. `--run-for=0` es el valor
predeterminado y espera hasta Ctrl+C o SIGTERM; una duración positiva permite
una prueba corta. No es una periodicidad de heartbeat.

Salida 0: operación correcta o cierre solicitado. Salida 2: argumentos o
configuración inválidos. Salida 1: fallo al escribir una respuesta informativa.
Los logs operativos van a stdout; los errores previos al arranque van a stderr.
`agent_started` y `agent_stopped` son INFO: se suprimen con nivel WARN/ERROR.

## Concurrencia, recursos y alcance

El agente no crea goroutines de trabajo, colas, canales de resultados, sockets
ni archivos persistentes. La goroutine principal espera en `ctx.Done()`.
`signal.NotifyContext` gestiona la notificación de Ctrl+C/SIGTERM; `stop()`
libera su registro. Una ejecución temporal usa `context.WithTimeout` y libera
el temporizador mediante `cancel()`. No hay bucle activo ni sondeo periódico.

Los dos eventos normales incluyen `scope=EDGE-01`; el arranque informa
`networking_enabled=false`. Esto no declara el nodo ACTIVE en Backend ni valida
la red. Los únicos límites nuevos son tamaño/formato de configuración y duración
opcional de esta prueba. No se declaran capabilities futuras como disponibles.

El binario ARM64 se genera con `CGO_ENABLED=0` y `GOARM64=v8.0`. No requiere
Go, libpcap, compilador C ni Internet en Orange Pi para ejecutarse. La estrategia
de compilación cambiará cuando EDGE-09 incorpore libpcap; no se instala nada ahora.
