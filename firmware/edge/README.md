# NG-Edge — agente Linux

Agente Go para Orange Pi Zero 3/Linux ARM64. Registra la sonda, mantiene su presencia por MQTT sobre TLS y ejecuta auditorías autorizadas por un inventario local. Incluye captura PCAP auxiliar, entrega HTTPS con SHA-256, cola persistente y servicio systemd.

## Requisitos

- Go 1.27.4 para compilar y ejecutar las pruebas de desarrollo.
- Linux ARM64 en la sonda; el binario compilado puede ejecutarse sin instalar Go.
- tcpdump/libpcap y permisos de captura cuando se habilita PCAP.
- Backend, broker MQTT y material TLS para los flujos con servicios externos. Consulta el [Full Lab del proyecto](../../README.md#full-lab-arquitectura-ideal-de-ejecución).

## Compilar y ejecutar

Desde `firmware/edge`:

```sh
go build -o bin/ng-edge .
./bin/ng-edge --version
./bin/ng-edge --config=config.example.json --check-config
./bin/ng-edge --config=config.example.json --run-for=2s
```

El ejemplo mínimo valida configuración y ciclo de vida sin conectarse a servicios. Para compilar el binario Linux ARM64:

```sh
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 GOARM64=v8.0 go build -o bin/ng-edge-linux-arm64 .
```

## Configuración y CLI

Copia un ejemplo a un archivo local y adapta las direcciones, interfaz, identidad y rutas. Las rutas relativas se resuelven respecto al JSON; el archivo no se recarga automáticamente.

| Ejemplo | Uso |
| --- | --- |
| [config.example.json](config.example.json) | Logs y ciclo de vida sin red |
| [config.mqtt.lite.example.json](config.mqtt.lite.example.json) | Transporte MQTT del laboratorio Lite |
| [config.presence.example.json](config.presence.example.json) | Registro HTTP independiente |
| [config.execution.example.json](config.execution.example.json) | MQTT backend, presencia, ejecución, outbox y opciones PCAP |
| [policy.example.json](policy.example.json) | Destinos, puertos y vectores autorizados localmente |
| [deploy/systemd/config.example.json](deploy/systemd/config.example.json) | Rutas para el servicio Linux |

Los bloques `mqtt`, `presence` y `execution` habilitan cada función explícitamente. El perfil MQTT `backend` requiere TLS/mTLS e identidades coincidentes. Las contraseñas y el JWT de evidencias se leen de archivos privados; los ejemplos no contienen secretos.

| Opción | Comportamiento |
| --- | --- |
| `--check-config` | Valida JSON y recursos locales habilitados sin conectar a la red |
| `--init-identity` | Crea o valida la identidad persistente sin tráfico de red |
| `--register-only` | Confirma el registro HTTP y termina, sin iniciar MQTT ni heartbeats |
| `--run-for=2s` | Limita la duración del proceso; sin esta opción espera Ctrl+C o SIGTERM |
| `--version` | Muestra la versión y el destino de compilación |

El funcionamiento normal confirma el registro antes de enviar heartbeats. Las opciones de identidad y registro independiente requieren `presence.enabled=true`.

## Vectores y compatibilidad

- TCP_CONNECT/CONNECTIVITY, TCP_PORT_CHECK y LIMITED_RECON/RECONNAISSANCE.
- DNS_CHECK para consultas **A** a un servidor autorizado.
- TLS_CHECK/TLS_AUDIT con verificación obligatoria de CA y hostname.
- Captura PCAP asociada a estos vectores; no se ofrece como vector PCAP independiente.

Cada orden necesita identidad, versión de contrato, commandId, caducidad y destino/puertos/vectores autorizados. La política local puede ser más restrictiva que la topología del servidor. Se rechazan tipos DNS no implementados, desactivar la verificación TLS, IPv6 y destinos fuera del alcance admitido. Consulta los [contratos compartidos](../../contracts/README.md).

**Límite conocido del backend:** un heartbeat ACTIVE que llega después de la reserva del servidor pero antes de que el agente reciba la orden puede liberar esa reserva. El agente publica EXECUTING mientras tiene trabajo, pero no puede conocer una reserva todavía no recibida. La corrección completa requiere mantener la reserva en el servidor durante la ejecución pendiente. El script de compatibilidad permite reproducir esta condición.

## Captura PCAP

### Configuración

La captura está deshabilitada por defecto. Añade este fragmento al bloque `execution` de la configuración local, conservando MQTT, presencia y política de inventario:

```json
{
  "capture": {
    "enabled": true,
    "directory": "state/pcap",
    "interfaceName": "enp1s0",
    "helperPath": "/usr/local/libexec/ng-edge/tcpdump"
  }
}
```

La interfaz se selecciona localmente; se rechaza `any`. El comando remoto no puede cambiarla, ampliar el filtro ni incrementar los límites. `--check-config` comprueba el helper y el directorio sin iniciar captura. Si el helper no puede arrancar, el vector no emite tráfico.

### Helper y permisos

Instala tcpdump/libpcap con el gestor de paquetes de Linux y prepara un helper dedicado, propiedad de root y ejecutable por el grupo del agente. El grupo `netguard` debe existir; la sección de systemd explica cómo crearlo con la definición incluida.

```sh
sudo install -d -o root -g netguard -m 0750 /usr/local/libexec/ng-edge
sudo install -o root -g netguard -m 0750 /usr/bin/tcpdump /usr/local/libexec/ng-edge/tcpdump
```

Adapta la ruta de tcpdump a tu distribución. Para ejecutar directamente como usuario sin privilegios, asigna al helper la capability de captura:

```sh
sudo setcap cap_net_raw=ep /usr/local/libexec/ng-edge/tcpdump
```

Con el servicio systemd, instala la copia sin capabilities de archivo y utiliza el drop-in PCAP descrito más adelante; el servicio proporciona CAP_NET_RAW. Al actualizar tcpdump, actualiza también la copia dedicada y sus permisos.

El helper se ejecuta con argumentos directos, sin shell, sin modo promiscuo (`-p`) y sin resolución de nombres (`-n`).

### Filtros, límites y archivos

- BPF obligatorio por IPv4 objetivo, transporte y puertos autorizados. DNS permite UDP/TCP; los demás vectores utilizan TCP.
- Máximo 10 segundos, 5 MiB, 1000 paquetes y snaplen 65535; el plazo del comando puede terminar antes. Se conservan registros PCAP completos.
- Directorio 0700 y archivos 0600, con nombre `<nodeId>-<executionId>-<aleatorio>.pcap`.
- Cuota de captura de 50 MiB y 32 archivos, reservando espacio para una captura completa. Sin espacio se rechaza la nueva captura.
- Al finalizar el vector, cancelarlo o alcanzar un límite se cierra el helper. SIGINT solicita su salida; si no termina en un segundo, se fuerza el cierre y se recoge el proceso hijo.
- Un error del vector conserva la captura válida; una captura corrupta se retira. La falta de permisos produce `CAPTURE_PERMISSION_DENIED` sin ejecutar el vector.

`capture_stored` registra la captura local y su correlación con la ejecución. Con entrega deshabilitada, los archivos se conservan hasta que el operador los retire. Una captura puede alcanzar su límite mientras el vector continúa dentro de su propio plazo.

## Entrega HTTPS y verificación

Para entregar la evidencia, habilita también `execution.upload`, junto con ejecución y captura:

```json
{
  "upload": {
    "enabled": true,
    "url": "https://backend.netguard.local/api/v1/evidence/pcap",
    "caFile": "certs/ca.crt",
    "tokenFile": "secrets/evidence-jwt"
  }
}
```

Aprovisiona un JWT válido para el backend en un archivo privado 0600. Se relee en cada carga para permitir rotación externa; el agente no emite ni renueva tokens. `--check-config` valida archivos y CA sin abrir HTTP.

El backend escucha HTTP y necesita un terminador TLS para este flujo. La carga exige HTTPS, TLS >=1.2 y CA/hostname válidos. No admite redirecciones ni proxies del entorno. Sin `caFile`, utiliza las autoridades del sistema.

La petición es `POST /api/v1/evidence/pcap`, con `Authorization: Bearer <JWT>` y estas partes multipart:

| Parte | Contenido |
| --- | --- |
| `executionId` | UUID original de la auditoría |
| `nodeId` | Identidad original del nodo |
| `sha256Hash` | SHA-256 hexadecimal del archivo finalizado |
| `fileName` | Nombre base asociado a nodo y ejecución |
| `file` | PCAP con MIME `application/vnd.tcpdump.pcap` y tamaño de la parte igual a sus bytes |

El tamaño y tipo se envían como metadatos de la parte binaria; `fileSizeBytes` y `evidenceType` no se añaden al formulario. El archivo debe ser regular, privado, PCAP completo y de hasta 5 MiB.

Solo HTTP 200/201 con recibo coincidente en nodo, ejecución, SHA-256, tamaño, MIME, ID UUID y `status=VERIFIED` confirma la entrega. La carga utiliza un plazo independiente de la medición; el cierre del agente cancela la transferencia.

La confirmación permite retirar el archivo local. Un fallo de entrega conserva el pendiente; un error de limpieza posterior se registra sin invalidar la transferencia confirmada. El resultado original del vector se conserva y la evidencia se confirma antes de publicar su telemetría.

MQTT transporta resultados y referencias de ejecución. Los binarios PCAP y rutas locales permanecen fuera de sus mensajes. Se omite `metrics.pcapEvidence` para conservar la clasificación del vector; el backend asocia la evidencia por executionId.

## Persistencia y reintentos

Con `execution.outbox.enabled=true`, el agente recupera pendientes tras reiniciar y reintenta fallos transitorios con backoff. El [ejemplo de ejecución](config.execution.example.json) permite 64 MiB, 2048 entradas y 64 pendientes, además de las cuotas propias de captura.

La outbox no equivale a una sesión MQTT persistente ni garantiza una única entrega en el servidor. Con ella deshabilitada no hay recuperación persistente de estados ni reenvío automático.

## Servicio systemd y recursos

[deploy/systemd/](deploy/systemd/) contiene la unidad, definición del usuario y configuración de ejemplo. Para crear la cuenta de servicio, desde `firmware/edge` en la sonda Linux:

```sh
sudo install -m 0644 deploy/systemd/ng-edge.sysusers.conf /etc/sysusers.d/ng-edge.conf
sudo systemd-sysusers /etc/sysusers.d/ng-edge.conf
```

Instala el binario apropiado para la sonda en `/usr/local/bin/ng-edge` y la unidad en `/etc/systemd/system/ng-edge.service`. Prepara `/etc/ng-edge/config.json`, la política y los secretos con permisos para la cuenta `netguard`.

Utiliza las rutas de estado `/var/lib/ng-edge` del ejemplo de systemd; la unidad protege los directorios personales. Si activas captura, instala el helper sin capabilities de archivo y el [drop-in PCAP](deploy/systemd/pcap/40-capture.conf) en `/etc/systemd/system/ng-edge.service.d/40-capture.conf`.

Después de aprovisionar y validar la configuración:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now ng-edge
journalctl -u ng-edge -f
sudo systemctl stop ng-edge
```

`resourceLogIntervalSeconds` activa logs `runtime_resources` con goroutines, memoria del runtime y ciclos GC: 0 deshabilita; se admiten intervalos de 5 a 3600 segundos. [sample-resources.py](tools/sample-resources.py) permite observar recursos de un proceso Linux.

## Pruebas

### Suite y compilaciones

Desde `firmware/edge`:

```sh
go test -race -count=1 -p=1 ./...
sh tools/check.sh
```

`check.sh` ejecuta tests, vet, comprobaciones CLI y compilación Linux AMD64/ARM64. Las integraciones con tcpdump, broker o backend externos requieren sus recursos; las pruebas optativas pueden omitirse si no están disponibles.

### Captura y entrega reales en Linux

Prepara dos copias de tcpdump: una con CAP_NET_RAW para captura y otra sin capability para comprobar rechazos. Ejecuta como usuario sin privilegios, desde `firmware/edge`:

```sh
NG_EDGE_CAPTURE_HELPER=/ruta/al/helper-con-capability \
NG_EDGE_CAPTURE_UNPRIVILEGED_HELPER=/ruta/al/helper-sin-capability \
NG_EDGE_TEST_ARTIFACT_DIR=/ruta/privada/artefactos \
go test -count=1 -v ./internal/capture ./internal/upload
```

Estas pruebas comprueban TCP autorizado, filtros, permisos, límites, cancelación y el flujo PCAP → SHA-256 → HTTPS → recibo. Se exportan `edge10-tcp.pcap` y `edge10-tcp.json` para revisar la captura y telemetría resultantes. El límite de tamaño se comprueba con registros sintéticos.

### Compatibilidad con el backend

Desde la raíz del repositorio, con dependencias del backend y cliente Prisma generado cuyo esquema coincida con el ref seleccionado:

```sh
NG_EDGE_GO_BIN=/ruta/a/go \
NG_EDGE_MAIN_REF=origin/main \
node firmware/edge/tools/test-edge-main-compat.cjs
```

Para verificar el contrato HTTPS/JWT con el PCAP y la telemetría exportados:

```sh
NG_EDGE_GO_BIN=/ruta/a/go \
NG_EDGE_MAIN_REF=origin/main \
NG_EDGE_PCAP_TEST_FILE=/ruta/privada/artefactos/edge10-tcp.pcap \
NG_EDGE_TELEMETRY_TEST_FILE=/ruta/privada/artefactos/edge10-tcp.json \
node firmware/edge/tools/test-backend-main.cjs
```

Los scripts consultan el ref en una copia temporal sin fusionar ramas. La integración HTTPS utiliza controlador, DTO, servicio y estrategia JWT reales, y comprueba hash, tamaño, identidad, idempotencia y rechazos de solicitudes inválidas. La persistencia y otros servicios se sustituyen por fixtures; estas comprobaciones requieren además las pruebas del Full Lab y hardware físico para acreditar el despliegue completo.
