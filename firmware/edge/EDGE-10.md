# HU-030 / EDGE-10 — SHA-256 y entrega HTTPS

Implementación sobre EDGE-09, versión 0.10.0. Se consultó `origin/main` en
`9cccce19d12a75b1f2e524cd7034496be0d4857c` mediante `git show` y copias temporales
obtenidas con `git archive`. No se fusionó main con feat/ng-edge ni se modificó
Backend, sus contratos o sus dependencias.

## Configuración local

Junto a `execution.capture.enabled=true`, activar `execution.upload`:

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

Las rutas de CA y token se resuelven respecto al JSON. Aprovisionar un JWT válido
para el endpoint del Backend en un archivo privado 0600. Se relee en cada carga
para permitir rotación externa; el firmware no guarda contraseñas de operador
ni emite o renueva tokens. `--check-config` comprueba archivos locales y CA sin
abrir conexión HTTP. La entrega está deshabilitada por defecto y exige ejecución
y captura habilitadas. La captura local de EDGE-09 sigue funcionando sola.

En el main revisado, `backend/src/main.ts` escucha HTTP. Para el despliegue se
requiere un terminador TLS delante de ese servicio, con certificado válido para
el hostname configurado. El firmware solo acepta HTTPS, TLS >=1.2 y verificación
CA/hostname; no ofrece `insecureSkipVerify`, HTTP alternativo ni redirecciones.
Sin `caFile` se utilizan las autoridades del sistema. No se usan proxies del entorno.

## Contrato existente de main

POST `/api/v1/evidence/pcap`, `Authorization: Bearer <JWT>`, multipart:

| Parte | Contenido |
| --- | --- |
| `executionId` | UUID original de la auditoría |
| `nodeId` | Identidad original del nodo |
| `sha256Hash` | SHA-256 hexadecimal del archivo finalizado |
| `fileName` | Nombre base del archivo, asociado a nodo/ejecución |
| `file` | PCAP, MIME `application/vnd.tcpdump.pcap`, Content-Length de la parte igual a sus bytes |

El DTO de main rechaza campos adicionales como `fileSizeBytes` y `evidenceType`.
El cliente conserva ese contrato: tamaño y tipo viajan como metadatos de la parte
binaria; el servidor calcula el tamaño real y devuelve tamaño/MIME/hash/identidad.
No se añadieron campos al formulario ni modificaciones al controlador/servicio.

Se acepta únicamente HTTP 200/201 con JSON acotado y recibo que coincida en
nodeId, executionId, SHA-256, fileSizeBytes, MIME, ID UUID y `status=VERIFIED`.
La lectura local exige archivo regular privado, PCAP completo y hasta 5 MiB.
No se transfieren archivos inválidos o demasiado grandes.

## Integración y estados

El capturador adjunta una referencia privada al archivo ya sincronizado/cerrado.
El ejecutor cancela el contexto de medición y entrega bajo el contexto vivo del
agente, con un plazo independiente de 30 s. El cierre del agente cancela la carga.
Así el vencimiento de la medición no impide entregar un PCAP ya finalizado.

Solo un recibo válido produce `evidence_confirmed` y permite retirar el archivo
local. El resultado original del vector se conserva. Si falla red, TLS, JWT,
tamaño o confirmación, se registra `evidence_pending`, se devuelve error técnico
y se mantiene el PCAP. Un error de limpieza posterior a una confirmación no
convierte esa confirmación en fallo de transferencia.

No se publican PCAP, rutas locales ni adjuntos privados en MQTT. Tampoco se añade
`metrics.pcapEvidence`: main usa su presencia para inferir un vector PCAP, lo cual
reclasificaría indebidamente una prueba TCP. Main ya consulta los registros PCAP
por executionId al procesar telemetría y adjunta sus referencias a los eventos;
por eso la carga se confirma antes de publicar la observación del vector.

La cuota de EDGE-09 sigue acotando pendientes a 50 MiB / 32 archivos. No hay cola
durable de estados ni reenvío automático/backoff; corresponden a EDGE-11.
El vector independiente PCAP continúa fuera de este incremento.

## Pruebas reproducibles

Desde `firmware/edge`, con Go 1.27.4:

```sh
go test -race -count=1 -p=1 ./...
sh tools/check.sh
```

Para la integración real captura -> HTTPS, usar los helpers de pruebas EDGE-09
y exportar `NG_EDGE_CAPTURE_HELPER`, `NG_EDGE_CAPTURE_UNPRIVILEGED_HELPER` y
`NG_EDGE_TEST_ARTIFACT_DIR` antes de ejecutar la suite. Se exportan
`edge10-tcp.pcap` y `edge10-tcp.json` para revisión.

Desde la raíz del repositorio, con las dependencias Backend y su cliente Prisma
generado disponibles (esquema idéntico al main seleccionado):

```sh
NG_EDGE_GO_BIN=/ruta/a/go \
NG_EDGE_MAIN_REF=origin/main \
NG_EDGE_PCAP_TEST_FILE=/ruta/al/edge10-tcp.pcap \
NG_EDGE_TELEMETRY_TEST_FILE=/ruta/al/edge10-tcp.json \
node firmware/edge/tools/test-backend-main.cjs
```

El script archiva main en un directorio temporal, compila sus clases, inicia una
instancia NestJS HTTPS con controlador/DTO/servicio y estrategia JWT reales, y
prueba el cliente Go contra ella. Comprueba archivo, hash, tamaño, identidad,
idempotencia, JWT inválido y rechazos por hash alterado, PCAP inválido, exceso
de tamaño y metadatos de formulario ajenos al contrato. Cierra el servidor y
retira el directorio temporal al finalizar.

Prisma y la consulta del usuario se sustituyen por fixtures; el archivo almacenado
es real. Esta prueba verifica la integración del contrato, no PostgreSQL real,
el proxy de producción, EMQX/OPNsense completos ni una Orange Pi física.

## Resultado de verificación — 2026-11-21

- `go test -race -json -count=1 -p=1 ./...` en netguard-edge-dev: **208 casos
  aprobados**, cero fallos; cuatro integraciones externas omitidas. La prueba
  externa de main se ejecutó por separado; las otras tres omisiones corresponden
  a fixtures previos de EMQX Lite y registro HTTP.
- Captura TCP real -> archivo cerrado -> SHA-256 -> HTTPS -> recibo verificado
  y limpieza local: aprobado en la VM. Rechazos de transferencia conservan PCAP.
- Integración con main `9cccce1`: PCAP real de la VM recibido y verificado,
  repetición idempotente, JWT inválido, hash/formato/tamaño y campos extra
  rechazados. Prisma/usuario son fixtures y el almacenamiento del archivo es real.
- `tools/check.sh` en la VM: suite sin race, `go vet`, CLI y compilación
  Linux AMD64/ARM64 aprobados.
- La telemetría real de TCP pasó el DTO y JSON Schema de ese mismo main y conservó
  su clasificación. No se incluyeron PCAP binarios ni rutas locales en MQTT.

Las evidencias están en `evidence/edge10/`, ignoradas por Git. El binario ARM64 se
compila para Orange Pi; no se ejecutó en hardware físico.
