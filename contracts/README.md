# NetGuard: Contratos de Comunicación y Protocolos de Telemetría (v1.0.0)

Este directorio define y versiona los contratos formales de comunicación entre el **Orquestador Central (Backend NestJS)** y las sondas de auditoría heterogéneas:
1. **NG-Micro:** Microcontrolador ESP32-WROOM-32 (firmware C++/FreeRTOS).
2. **NG-Edge:** Computadora de placa reducida Orange Pi Zero 3 (agente Linux ARM64 en Go).

Todos los contratos están estandarizados mediante **JSON Schema (Draft-07 / 2020-12)** y garantizan la compatibilidad retroactiva, la extensibilidad modular y el tipado estricto en Backend, Frontend y Firmware.

---

## 1. Canales y Tópicos MQTT 5 / TLS

Toda la comunicación de red en el laboratorio físico y virtualizado se realiza a través del broker **EMQX Enterprise** en el puerto seguro `8883` utilizando **TLS v1.3 / v1.2** con validación estricta de la Autoridad Certificadora (`certs/ca.crt`) y credenciales seguras PBKDF2/mTLS.

| Canal / Tópico | Dirección | QoS | Propósito | Frecuencia |
| :--- | :--- | :---: | :--- | :--- |
| `netguard/nodes/{nodeId}/register` | Sonda $\rightarrow$ Backend | 1 | Registro inicial e inventario de capacidades | Al boot / arranque |
| `netguard/nodes/{nodeId}/heartbeat` | Sonda $\rightarrow$ Backend | 1 | Keep-alive, telemetría de salud y disponibilidad | Cada 4s (Timeout 15s) |
| `netguard/nodes/{nodeId}/command` | Backend $\rightarrow$ Sonda | 1 | Despacho de órdenes de auditoría autorizadas | Bajo demanda |
| `netguard/nodes/{nodeId}/telemetry` | Sonda $\rightarrow$ Backend | 1 | Reporte de resultados de medición y evidencias | Al concluir prueba |

> [!IMPORTANT]
> - El identificador `{nodeId}` en el tópico MQTT **debe coincidir exactamente** con el campo `nodeId` dentro del payload JSON. Cualquier discrepancia provoca el descarte inmediato del mensaje en el Backend (`Incongruencia entre tópico y payload`).
> - Todas las publicaciones críticas (comandos, telemetría, registro y heartbeats) utilizan **QoS 1** para garantizar entrega confiable a través del firewall perimetral (OPNsense).

---

## 2. Tipos de Sondas y Matriz de Capacidades (`capabilities`)

Para evitar enviar comandos no soportados por microcontroladores limitados en RAM, el Backend consulta las capacidades declaradas en el registro del nodo:

| Capacidad | Vector Asociado | Soportado por ESP32 | Soportado por Orange Pi | Descripción |
| :--- | :--- | :---: | :---: | :--- |
| `TCP_CONNECT` | `CONNECTIVITY`, `TCP_CONNECT` | Sí | Sí | Intento de apertura de socket TCP puntual hacia IP y puerto específico. |
| `TCP_PORT_CHECK` | `TCP_PORT_CHECK` | Sí (rango corto) | Sí | Verificación de lista acotada de puertos críticos (ej. 22, 80, 443, 8080). |
| `LIMITED_RECON` | `RECONNAISSANCE`, `LIMITED_RECON` | Sí (hasta 10 puertos) | Sí (rango completo) | Escaneo secuencial para detectar servicios expuestos no autorizados. |
| `DNS_CHECK` | `DNS_CHECK` | No | Sí | Resolución directa de nombres de dominio y detección de fuga DNS. |
| `TLS_CHECK` | `TLS_AUDIT`, `TLS_CHECK` | Parcial (solo handshake) | Sí (cadena completa x509) | Inspección de certificados x509, cipher suites y SNI. |
| `PCAP` | `PCAP` | No | Sí | Captura de paquetes crudos mediante `libpcap` y cálculo de hash SHA-256. |

---

## 3. Catálogo de Esquemas JSON

NG-Edge hasta EDGE-08 utiliza además
`commands/edge-audit-command.schema.json`, que extiende el contrato compartido:
exige `parameters.commandId`, `contractVersion=1.0.0` y `expiresAt`; restringe
los vectores a los implementados y no permite desactivar la verificación TLS.
El contrato base conserva compatibilidad con comandos NG-Micro anteriores.
La autorización por inventario y los límites efectivos también se validan
localmente antes de ejecutar. Véase la
[guía EDGE-04 a EDGE-08](../docs/edge-04-08-development.md).

Los esquemas se ubican en las siguientes subcarpetas:

1. **Registro e Inventario de Sondas (`contracts/nodes/register.schema.json`):**
   - Valida `nodeId`, `nodeType` (`ESP32` | `ORANGE_PI`), `firmwareVersion`, `ipAddress`, `logicalSegment` y `capabilities`.
   - Soporta alias heredados (`ip`, `segmentId`, `logical_segment`) para compatibilidad retroactiva.

2. **Heartbeats y Estado del Nodo (`contracts/nodes/heartbeat.schema.json`):**
   - Valida `nodeId`, `firmwareVersion`, `status` (`ACTIVE`, `EXECUTING`, `ERROR`, `INACTIVE`), `timestamp`, y métricas opcionales (`freeHeapBytes`, `cpuUsagePercent`, `memoryUsedBytes`).

3. **Despacho de Comandos de Auditoría (`contracts/commands/audit-command.schema.json`):**
   - Valida `command` (`RUN_AUDIT`), `executionId` (UUIDv4/v7), `testCaseId` (UUID), `auditId`, `nodeId`, `vector`, `targetIp`, `protocol`, `port` y el bloque `parameters` (`timeoutMs`, `ports`, `dnsQuery`, `tlsHostname`, `pcapConfig`).

4. **Telemetría y Evidencias de Ejecución (`contracts/telemetry/telemetry.schema.json`):**
   - Valida `executionId`, `nodeId`, `targetId`, `timestamp`, `status` (`SUCCESS`, `TIMEOUT`, `REFUSED`, `UNREACHABLE`, `ERROR`), `observedResult` (`ALLOWED`, `BLOCKED`, `UNREACHABLE`), `durationMs` y el bloque de métricas detalladas (`rttMs`, `openPorts`, `dnsDetails`, `tlsDetails`, `pcapEvidence`).

---

## 4. Ejemplos de Fixtures (Válidos e Inválidos)

Para pruebas automatizadas en CI y validación local de desarrolladores, el subdirectorio `contracts/fixtures/` contiene muestras representativas:

- `contracts/fixtures/nodes/`:
  - `register.esp32.valid.json`: Registro estándar de sonda ESP32.
  - `register.orangepi.valid.json`: Registro de nodo Orange Pi Zero 3 con capacidades avanzadas (`PCAP`, `DNS_CHECK`, etc.).
  - `register.invalid.json`: Payload defectuoso (IP inválida, sin nodeId) que debe ser rechazado.
- `contracts/fixtures/commands/`:
  - `command.tcp-connect.valid.json`: Orden de prueba TCP connect puntual.
  - `command.recon.valid.json`: Orden de escaneo de múltiples puertos.
  - `command.dns-check.valid.json`: Orden de verificación de consultas DNS.
  - `command.tls-check.valid.json`: Orden de inspección criptográfica TLS.
  - `command.pcap.valid.json`: Orden de captura de tráfico con libpcap.
  - `command.invalid.json`: Comando malformado (sin executionId, timeout fuera de rango).
- `contracts/fixtures/telemetry/`:
  - `telemetry.esp32.valid.json`: Resultado clásico de ESP32 con `rttMs`.
  - `telemetry.orangepi-recon.valid.json`: Resultado de escaneo con lista de puertos abiertos/cerrados.
  - `telemetry.orangepi-dns.valid.json`: Resultado de prueba DNS con IPs resueltas.
  - `telemetry.orangepi-tls.valid.json`: Inspección de certificado y versión TLS.
  - `telemetry.orangepi-pcap.valid.json`: Evidencia PCAP con hash SHA-256 inmutable y bytes capturados.
  - `telemetry.invalid.json`: Telemetría corrupta (status no reconocido, UUID faltante).

---

## 5. Ejecución del Validador de Contratos

Para ejecutar la verificación estricta de todos los contratos y fixtures contra el motor JSON Schema (AJV):

```bash
# Desde la raíz del monorepo
npm run test:contracts

# O directamente mediante Node
node scripts/verify-contracts.cjs
```
