# Compatibilidad EDGE-04–09 con main — 2026-11-21

Referencia revisada: `origin/main` en
`9cccce19d12a75b1f2e524cd7034496be0d4857c`. Se mantiene `feat/ng-edge`, sin merge,
cherry-pick ni modificaciones a Backend o contratos compartidos. Se preserva el
incremento EDGE-10 que estaba pendiente de commit.

## Resultado y correcciones

Los flujos de aplicación de las HU se verifican con el despachador,
`EvidenceService`, sus DTO, `EvaluationEngineService` y `NodesService` reales de
main, compilados en una copia temporal. El firmware recibe el JSON generado por
main, lo admite en su ejecutor, realiza la medición y devuelve progreso y
telemetría; main procesa esos mensajes y evalúa/persiste mediante fixtures.

| HU | Verificación |
| --- | --- |
| EDGE-04 | Metadatos reales commandId/contractVersion/expiresAt; rechazo sin tráfico por nodo, vencimiento y versión; duplicado ejecutado una sola vez; RECEIVED → RUNNING → telemetría y error correlacionado. |
| EDGE-05 | TCP abierto, RST y timeout acotado; alias CONNECTIVITY; veredictos calculados por main. El timeout se inyecta en el dialer; abierto/RST usan sockets reales. |
| EDGE-06 | TCP_PORT_CHECK, LIMITED_RECON y RECONNAISSANCE; puertos mixtos; lista predeterminada explícita generada por main; resultados PASS/FAIL y observaciones por puerto. |
| EDGE-07 | DNS A y NXDOMAIN mediante UDP real; servidor seleccionado por alias local autorizado; evaluación DNS de main. |
| EDGE-08 | TLS real, alias TLS_AUDIT, CA confiable/no confiable y hostname discordante. Rechazo controlado de verifyCertificate=false. |
| EDGE-09 | Captura real del TCP disparado por main; archivo legible y telemetría sin binario, ruta local ni reclasificación a vector PCAP. Se mantienen las pruebas de límites/filtros/cierre de EDGE-09. |

Se corrigieron tres diferencias dentro del firmware:

1. **Contención de laboratorio.** `AllowedTargetIPv4` agrega los rangos RFC 5737
   (192.0.2/24, 198.51.100/24 y 203.0.113/24) y CGNAT (100.64/10) que main ya
   permite, además de RFC 1918/loopback. Se aplica tanto a inventario como a
   captura. Cada destino/puerto/vector sigue necesitando autorización explícita
   local. No se permiten IP públicas globales, IPv6 ni direcciones no inventariadas.
2. **Alias DNS.** main conserva el identificador del activo DNS en dnsServer.
   Se acepta ese alias si el inventario local también le asigna exactamente la IP
   efectiva, capability DNS_CHECK y puerto solicitado. No se cambia targetId ni
   se admiten resolutores nuevos a partir del comando.
3. **Heartbeat mientras se ejecuta.** Antes se enviaba ACTIVE siempre. El ejecutor
   expone su ocupación (incluye cola, medición y entrega de evidencias); el heartbeat
   publica EXECUTING mientras está ocupado y vuelve a ACTIVE al terminar. Así main
   no libera una sonda que ya está procesando una auditoría.

## Límite pendiente en main: reserva anterior a RECEIVED

**No se acredita compatibilidad total del bloqueo de despacho ante todas las
intercalaciones de mensajes.** Se reprodujo con `NodesService.processHeartbeat`:

1. `TestCasesService.executeTestCase` reserva la sonda como EXECUTING y publica.
2. Antes de que el firmware reciba el comando, llega un heartbeat ACTIVE emitido
   mientras el ejecutor todavía estaba vacío.
3. main cambia la sonda a ACTIVE y permite potencialmente otra orden.

En el main revisado, `nodes.service.ts` preserva EXECUTING solo si `dto.status`
está omitido. Omitirlo desde firmware incumpliría el JSON Schema de heartbeat,
que exige status. La corrección del firmware cubre la cola y ejecución ya
admitidas, pero no puede conocer una reserva del servidor aún no recibida.

La solución completa requiere un cambio separado de Backend: mantener la
reserva mientras exista una ejecución pendiente/enviada/recibida/en curso y
conciliarla con resultados y recuperación. No se modificó Backend. La prueba
imprime `LIMITACION main` al reproducir este caso y separa esa condición de las
pruebas de los flujos soportados.

## Perfil compatible y rechazos deliberados

- main genera los metadatos de EDGE-04 aunque sus fixtures antiguos de comandos
  no siempre los incluyen. No se relajaron versión, caducidad ni deduplicación.
- DNS_CHECK implementa A, según EDGE-07. AAAA/CNAME/TXT/MX/PTR ofrecidos por el
  catálogo más amplio de main se rechazan; no se anuncian como implementados.
- Se mantienen máximos de 30 s TCP/TLS y 15 s DNS; reconocimiento hasta 60 s.
  El validador genérico de main admite timeoutMs hasta 60 s incluso donde su
  catálogo indica un máximo menor; firmware rechaza esos excesos.
- El inventario local puede ser más restrictivo que la topología del servidor.
  Los puertos predeterminados de reconocimiento deben estar autorizados o se
  debe solicitar una lista explícita admitida. Si una sustitución DNS cambia la
  pareja targetId/targetIp, esa pareja también debe existir en el inventario.
- TLS siempre verifica CA/hostname. `verifyCertificate=false` no se ejecuta.
- La captura de EDGE-09 es auxiliar local. No se anuncia ni ejecuta PCAP como
  vector independiente; main lo rechaza por capability. No se amplió esa HU.
- El consumidor MQTT real de main usa `validate(dto)` sin whitelist. Los detalles
  adicionales de DNS/TLS conservados por firmware también pasan el JSON Schema;
  no se confundió esa ruta con el ValidationPipe estricto de los endpoints HTTP.

## Reproducción

Desde la raíz, con dependencias Backend y cliente Prisma generado cuyo esquema
coincida con el ref seleccionado:

```sh
NG_EDGE_GO_BIN=/ruta/a/go \
NG_EDGE_MAIN_REF=origin/main \
node firmware/edge/tools/test-edge-main-compat.cjs
```

Para ejecutar el firmware en la VM y el consumidor main en el host:

```sh
NG_EDGE_SSH_TARGET=netguard@192.168.122.12 \
NG_EDGE_MAIN_ROUNDTRIP_DIR=/ruta/al/repositorio/firmware/edge/evidence/compat-main/bridge \
NG_EDGE_CAPTURE_HELPER=/ruta/al/tcpdump-con-capability \
node firmware/edge/tools/test-edge-main-compat.cjs
```

Cada ejecución usa un subdirectorio único. El script archiva/compila main sin
cambiar de rama. El puerto de mensajes y Prisma/topología se sustituyen por
fixtures; los vectores usan TCP, DNS y TLS locales reales y el capturador usa
libpcap en la VM. No se acreditan EMQX/OPNsense, PostgreSQL, carrera de red física
ni ejecución en Orange Pi real. Los procesos y helpers de pruebas se cierran y
la VM se apaga al concluir. Logs y capturas: `evidence/compat-main/` (ignorados).

## Evidencia de esta revisión

- Puente main ↔ firmware en la VM: **23 escenarios** (15 mediciones, dos
  admisiones sin medir y seis rechazos del firmware) y dos rechazos previos de
  Backend. Se reprodujo además la reserva liberada por heartbeat ACTIVE previo.
- Suite completa de Go con detector de carreras en la VM: **222 casos aprobados,
  cero fallos y cinco integraciones externas omitidas**. El puente de main se
  ejecutó por separado. Las demás omisiones corresponden a EMQX Lite, registro
  HTTP externo y la integración de carga HTTPS de EDGE-10, ya verificada en su
  incremento anterior.
- `tools/check.sh`: tests sin race, `go vet`, CLI y binarios Linux AMD64/ARM64
  aprobados.
- La suite del host también pasó; Backend, contratos y scripts compartidos
  permanecen sin cambios. Las modificaciones de EDGE-10 se conservaron.

Logs principales: `evidence/compat-main/main-roundtrip-vm-final.txt` y
`evidence/compat-main/go-test-vm.jsonl`. El timeout de la matriz se simula en el
conector; TCP abierto/cerrado, DNS, TLS y libpcap sí se ejecutan en la VM.
