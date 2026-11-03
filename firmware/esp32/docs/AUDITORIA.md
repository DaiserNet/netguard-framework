# Auditoría e incremento ESP32 — 2026-11-02

## Inspección previa a cambios

La raíz abierta contiene dos repositorios hermanos. No hay AGENTS.md en ellos.
`netguard-framework` contiene backend NestJS/Prisma, frontend Angular y firmware.
`netguard-test-lab-lite` contiene infraestructura Docker, simuladores y Fixture API.
El directorio completo `firmware/esp32/netguard_micro/` aparecía sin seguimiento;
se conserva y amplía. No se modifica Backend ni laboratorio.

| Componente | Archivo encontrado | Función | Estado inicial | Problema detectado | Acción recomendada |
|---|---|---|---|---|---|
| Proyecto ESP32 | `netguard_micro/{sdkconfig,CMakeLists.txt}` | Build | ESP-IDF 6.1.0, target esp32 | CMake sólo compila main.c | Conservar versión; incorporar módulos |
| Arranque | `netguard_micro/main/main.c` | Inicio | Wi-Fi static, sin app_main | Falta app_main/NVS | Mover Wi-Fi existente a net_wifi.c; inicializar sin borrar NVS |
| Wi-Fi | `netguard_micro/main/net_wifi.{c,h}` | STA DHCP | Archivos inicialmente vacíos | Implementación aún en main.c | Reutilizar eventos, exportar API de IP |
| Configuración | `netguard_micro/main/Kconfig.projbuild` | SSID/identidad/destino | Parcial | Sin HTTP/MQTT/policy de puertos | Valores vacíos para secretos y allowlist explícita |
| Dev Container firmware | `netguard_micro/.devcontainer/Dockerfile` | Entorno opcional | Template con imagen latest; no usado | Puede seleccionar otra versión IDF | Usar instalación Windows6.1 verificada; fijar y verificar tag antes de usar contenedor |
| Edge | `firmware/edge/README.md` | Agente Orange Pi | Sólo README en carpeta inspeccionada | Sin agente real para estas pruebas | No confundir simulador Python Lite con firmware Edge |
| Frontend | `frontend/src/app/features/nodes/pages/nodes-page/nodes-page.component.html` | Visualización de nodos | Renderiza firmware/segmento/actividad en fuente | No validado con nodo físico/Backend | Mantener criterio dashboard pendiente |
| Registro | `backend/src/modules/nodes/{nodes.controller.ts,nodes.service.ts,dto/register-node.dto.ts}` | HTTP upsert | Implementado | Alias extra aceptados, no necesarios | Enviar sólo cuatro campos canónicos; HTTP 200 |
| Heartbeat | `backend/src/modules/nodes/nodes.service.ts` | Actividad | Consumidor real | EXECUTING no vuelve a ACTIVE con heartbeat ACTIVE | Documentar limitación; no manipular registro como cierre de ejecución |
| Despacho | `backend/src/modules/test-cases/test-cases.service.ts` | RUN_AUDIT | Implementado | CONNECTIVITY/RECONNAISSANCE; no lista de puertos recon | Adaptar CONNECTIVITY; recon sólo con lista explícita |
| Resultados | `backend/src/shared/infrastructure/mqtt/mqtt.service.ts` | Transporte | ACL/wildcards disponibles | No existe consumidor ni DTO de telemetría | Publicar contrato provisional documentado, integración pendiente |
| Servicios Lite | `../netguard-test-lab-lite/compose.yaml` | Docker bridge/NAT | Activos según docker ps | Fixture API no es registro NestJS | Stub HTTP separado bajo firmware |
| MQTT Lite | `../netguard-test-lab-lite/emqx/{base.hocon,acl.conf}` | MQTT5 TLS | Activo 8883 | v1/commands, contraseña, no mTLS | Perfil de transporte Lite explícito |
| MQTT Backend | `backend/infra/emqx/{emqx.conf,acl.conf}` | MQTT5 mTLS | Configuración de referencia | command singular sin v1, CN=nodeId | Perfil Backend por defecto; certificado propio |
| AP físico | `../netguard-test-lab-lite/docs/FREERTOS_AP_HARDWARE.md` | Diseño LAN | Documentado | No demuestra AP operativo ni aislamiento | Verificar router sin WAN, DHCP y aislamiento clientes desactivado |
| Exposición LAN | `../netguard-test-lab-lite/scripts/enable-hardware.sh` | Publicar 8883/8088 | Publicación observada | Windows/WSL/firewall pueden impedir acceso físico | Verificar desde ESP32, sin cambiar reglas automáticamente |
| DNS/NTP | Guía física/Kconfig | Tiempo y nombres | No hay servicio DNS/NTP en Compose | 192.168.50.1 no garantiza NTP | Provisionar hora o NTP local real, nunca omitir validación TLS |

## Plan del incremento

1. Arranque/NVS, identidad persistente, configuración y Wi-Fi.
2. Registro HTTP aislado en tarea, validación respuesta, suspensión HTTP 400 y backoff.
3. MQTT5/TLS, perfil de topics, cola de comandos y heartbeat independiente 4 s.
4. TCP no bloqueante 500 ms; recon secuencial con máximo ocho puertos autorizados.
5. Unity, servicios auxiliares y guías; compilar con toolchain real y registrar evidencia.

## Contratos y diferencias confirmadas

| Aspecto | Backend real | Firmware inicial | Decisión |
|---|---|---|---|
| Registro | POST /api/v1/nodes/register, HTTP 200; sin guard de JWT | Ausente | esp_http_client, sin Authorization |
| Campos | nodeId <=50, firmwareVersion <=50, ipAddress, logicalSegment <=100 | Ausentes | Canónicos, IP de esp_netif, versión esp_app_desc |
| Respuesta | ip (no ipAddress), status ACTIVE, fechas ISO, errorReason null | Ausente | Validar identidad/IP/versión/segmento/estado/fechas/error |
| Repetición | Prisma upsert por nodeId | Ausente | Identidad NVS; repetir boot/cambio IP |
| Heartbeat | netguard/nodes/{id}/heartbeat, QoS1; acepta nodeId/status/firmwareVersion | Ausente | Cada 4 s; ACTIVE/EXECUTING; un task |
| Identidad heartbeat | Consumidor prioriza nodeId del cuerpo sobre topic | Ausente | Firmware hace coincidir ambos; responsable Backend debe validar correspondencia para impedir suplantación entre nodos |
| Comando | netguard/nodes/{id}/command; RUN_AUDIT, CONNECTIVITY/RECONNAISSANCE | Ausente | CONNECTIVITY→TCP_CONNECT; RECONNAISSANCE→LIMITED_RECON |
| Timeout | parameters.timeoutMs 5000/15000 por ejecución | Ausente | Conexión fija 500 ms, no ampliar timeout por payload |
| Recon | No emite parameters.ports | Ausente | Rechazar sin lista; extensión pendiente de acuerdo |
| Telemetría | ACL permite /telemetry y /result; no consumidor | Ausente | /telemetry provisional, sin afirmar persistencia |
| Lite | netguard/v1/nodes/{id}/commands, heartbeat/results; payload snake_case del simulador | Ausente | Sólo adaptar topics; herramientas envían RUN_AUDIT real; no imitar simulador |
| Semántica | HU pide refused/timeout BLOCKED; Lite recomienda ERROR para refused | Ausente | BLOCKED + diagnóstico CONNECTION_REFUSED/TIMEOUT; no evidencia firewall |

## Red observada y red física pendiente

Observado: NIC Ethernet host `192.168.50.10`; Wi-Fi host `192.168.1.71`;
WSL `172.23.224.1`. No se inspeccionaron reglas de forwarding ni router.
`docker ps` confirmó EMQX en 192.168.50.10:8883, TCP en :8088,
Fixture API 127.0.0.1:8000 y PostgreSQL 127.0.0.1:5432. Backend :3000
se verifica separadamente en el registro de pruebas.

Actualización física: COM9 es ESP32-D0WD-V3 rev3.1. Después de flashear se observó
DHCP **192.168.50.253/24**, gateway **192.168.50.1**, Wi-Fi WPA2-PSK y conexión
a PC192.168.50.10. El rango100–199 de la guía era un ejemplo, no el rango DHCP
real demostrado. Se probaron HTTP3000 del stub, MQTT5/TLS8883 y TCP8088 desde
la placa; :6553 produce timeout. No se verificó ausencia de WAN/ICS del AP/host.
Al apagar10s/restaurar el AP, DHCP cambió a **192.168.50.254/24**. Se observó
re-registro HTTP con la nueva IP, reconexión MQTT/SUBACK QoS1 y heartbeat4000ms
con el mismo contador/tarea. La IP final de esta sesión es .254, no una reserva.

```mermaid
flowchart LR
  E[ESP32 STA .253 inicial / .254 tras recuperación] --> A[AP físico / gateway 192.168.50.1]
  A --> H[PC Ethernet 192.168.50.10]
  H --> B[Backend o stub HTTP :3000]
  H --> M[Docker NAT / EMQX TLS :8883]
  H --> T[Docker NAT :8088 a tcp-target:8080]
  L[PC localhost] --> F[Fixture API :8000 / PostgreSQL :5432]
```

La LAN Lite no crea VLAN ni filtrado entre segmentos. Docker usa redes bridge
`mgmt` y `targets`, sin `internal: true`; puede haber NAT/salida del host.
Tener direcciones privadas no demuestra aislamiento. No usar localhost, emqx ni
tcp-target en el ESP32. El AP/DHCP/DNS/NTP no son creados por Docker.

Credenciales: Lite usa usuario dedicado ng-micro-dev para NG-MICRO-DEV;
Backend usa CN/username igual a nodeId y contraseña propia más mTLS.
Las contraseñas sólo se consultan/provisionan localmente, no se copian aquí.
La CA debe validar el SAN del hostname/IP usado y la fecha del dispositivo.
El bootstrap EMQX existente no garantiza añadir usuarios al editar CSV/JSON.

## Límites de integración

No se declara HU-003 integral: faltan evidencia física y dashboard.
Sin consumidor de telemetría Backend no puede cerrar ejecución/persistir resultado;
un nodo puede quedarse EXECUTING aunque el firmware termine. No se cambia Backend.
Las ACL Lite deniegan topics Backend; no son intercambiables sólo cambiando URI.
