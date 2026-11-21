# HU-029 / EDGE-09 — captura PCAP local

Versión 0.9.0. Implementa captura sobre una interfaz autorizada mediante libpcap,
a través del ejecutable tcpdump del sistema. El agente Go conserva compilación
ARM64 con `CGO_ENABLED=0`. Solo se modificó `firmware/edge`.

## Configuración

La captura está deshabilitada por defecto. Para activarla, agregar este bloque a
`execution` en la configuración local, junto con el inventario y MQTT existentes:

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

`directory` se resuelve respecto al archivo JSON. La interfaz es una decisión
local del administrador; se rechaza `any`. El comando recibido no puede cambiar
la interfaz, ampliar el filtro ni incrementar los límites. `--check-config`
comprueba el helper y el directorio local, sin iniciar captura.

Con captura habilitada, cada vector existente y autorizado (TCP, reconocimiento,
DNS A o TLS) se ejecuta entre el inicio confirmado y el cierre de su captura.
La validación del inventario se conserva y se repite antes de iniciar el helper.
Si la captura no puede arrancar, el vector no emite tráfico.

La integración funciona con los comandos actuales del Backend: no requiere
campos nuevos ni cambios en el servidor. Las capabilities siguen describiendo
los cinco vectores ejecutables de EDGE-08; la captura es una función auxiliar
local. El comando independiente `PCAP` continúa rechazándose como antes.

## Preparación Linux

Instalar tcpdump/libpcap mediante el gestor de paquetes de la distribución.
Preparar un helper dedicado, propiedad de root y ejecutable únicamente por el
grupo del agente (adaptar el grupo si no se llama `netguard`):

```sh
sudo install -d -o root -g netguard -m 0750 /usr/local/libexec/ng-edge
sudo install -o root -g netguard -m 0750 /usr/bin/tcpdump /usr/local/libexec/ng-edge/tcpdump
sudo setcap cap_net_raw=ep /usr/local/libexec/ng-edge/tcpdump
```

El agente permanece sin privilegios. El helper utiliza solo CAP_NET_RAW y no
activa modo promiscuo (`-p`); tampoco resuelve nombres (`-n`). Se ejecuta con
argumentos directos, sin shell. La copia dedicada debe actualizarse y recuperar
su capability después de actualizar tcpdump. No se instala aún servicio systemd.

## Límites, archivos y cierre

- BPF obligatorio: IPv4 objetivo AND transporte AND puertos del inventario.
  DNS permite UDP/TCP; los demás vectores usan TCP. No se acepta BPF remoto.
- Máximo diez segundos, cinco MiB (5 × 1024 × 1024 bytes), 1000 paquetes y
  snaplen 65535. El plazo del comando puede terminar antes. Se conservan registros
  PCAP completos; no se escriben paquetes parcialmente al alcanzar tamaño/plazo.
- Directorio 0700 y archivos 0600. El nombre es
  `<nodeId>-<executionId>-<aleatorio>.pcap`, manteniendo la correlación de la HU.
- Finalizar el vector, cancelarlo o alcanzar un límite cierra la captura. SIGINT
  solicita el cierre del helper y, si no termina en un segundo, se fuerza su salida.
  El archivo se sincroniza/cierra y el proceso hijo se recoge antes de devolver.
- Un error del vector conserva la captura válida. Una captura corrupta se retira.
  La falta de permisos produce `CAPTURE_PERMISSION_DENIED` sin ejecutar el vector.
- Cuota local: 50 MiB y 32 archivos, reservando espacio para una captura completa.
  Sin espacio se rechaza la captura nueva; no se borran archivos anteriores.
  Los archivos se conservan localmente hasta que el operador los retire.

`capture_stored` registra nodeId, executionId, bytes, paquetes y stopReason. El
resultado MQTT mantiene la observación del vector original; no publica PCAP,
rutas locales ni una confirmación de entrega. Una captura puede terminar por el
límite mientras el vector continúa dentro de su propio plazo.

El SHA-256 del PCAP y su entrega por HTTPS corresponden al incremento
[EDGE-10](EDGE-10.md). EDGE-09 puede seguir funcionando solo con captura local,
sin activar la entrega.

## Pruebas

Desde `firmware/edge`, con Go 1.27.4:

```sh
go test -race -count=1 -p=1 ./...
sh tools/check.sh
```

Para pruebas reales Linux, usar dos copias de tcpdump: una con la capability y
otra sin ella. Ejecutar como usuario sin privilegios:

```sh
NG_EDGE_CAPTURE_HELPER=/ruta/al/helper-con-capability \
NG_EDGE_CAPTURE_UNPRIVILEGED_HELPER=/ruta/al/helper-sin-capability \
NG_EDGE_TEST_ARTIFACT_DIR=/ruta/privada/artefactos \
go test -count=1 -v ./internal/capture
```

Se comprueba TCP autorizado, PCAP legible con tcpdump offline y exclusión de otro
puerto, otra IP y UDP. Otra prueba ejecuta el vector TCP real dentro del wrapper
de captura y conserva la telemetría compatible. Se prueban además el límite real
de 5 MiB con registros sintéticos, plazo reducido, cancelación, errores del vector,
permisos, correlación y cuota, sin generar grandes volúmenes de tráfico de red.
Sin las variables anteriores, solo se omiten las integraciones con tcpdump real.

## Validación realizada — 2026-11-21

En `netguard-edge-dev`, Go 1.27.4 y tcpdump 4.99.5/libpcap 1.10.5:

- Suite completa con `-race`: **187 casos aprobados y cero fallos**; tres
  integraciones externas previas (EMQX Lite y registro HTTP externo) omitidas.
- Pruebas reales de PCAP legible, filtros, permisos, vector TCP y límite de diez
  segundos: aprobadas. El límite de cinco MiB se comprobó con registros sintéticos.
- `tools/check.sh`: tests, `go vet`, CLI y compilación Linux AMD64/ARM64 aprobados.
- Los 27 contratos y la telemetría real se validaron sin modificar los contratos
  compartidos, sus scripts ni Backend.

Logs y capturas en `evidence/edge09/` (ignorados por Git). Binarios en `bin/`.
La ejecución real se hizo en la VM; el binario ARM64 no se ejecutó en Orange Pi
física. Los helpers temporales de pruebas se retiran al cerrar el entorno.
