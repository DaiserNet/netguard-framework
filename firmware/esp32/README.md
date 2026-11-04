# NetGuard Micro — ESP32 / ESP-IDF 6.1.0

[Aceptación de todas las historias relacionadas con firmware](docs/ACEPTACION_HU_FIRMWARE_2026-11-03.md):
57 comprobaciones con backend real y ESP32 físico, 48 aprobadas y 9 pendientes/fallidas.
La matriz separa el comportamiento correcto del ESP de los bloqueos del servidor y del entorno.

Versión actual **1.1.2**: [integración con el backend de main y pruebas físicas](docs/INTEGRACION_MAIN_2026-11-03.md).
Adapta la telemetría TCP al contrato nativo y sincroniza NTP antes de MQTT.
Se comprobaron ingesta, persistencia y evaluación con el ESP físico. HU-005 sigue
parcial por los defectos de transición y eventos del servidor documentados allí;
HU-010 requiere cambios en el contrato de reconocimiento del backend.

Antecedentes: [conexión física Lite 1.1.1](docs/LAB_LITE_192_168_50_252.md),
[revisión del modelo de presencia](docs/HU005_REVISION_2026-11-03.md) y
[validación física 1.1.0](docs/VALIDACION_FISICA_2026-11-02.md).
El backend de main ya incluye consumidor de telemetría y gateway WebSocket;
las limitaciones de versiones anteriores son históricas.

Firmware incremental en `netguard_micro`, target real **esp32**.

- [Auditoría, mapa de red y diferencias Backend](docs/AUDITORIA.md)
- [Compilar, flashear, conectar AP y probar](docs/PRUEBAS.md)
- [Resultados y criterios de aceptación](docs/RESULTADOS.md)

Sólo se modifican archivos bajo firmware/esp32. El perfil principal sigue registro
HTTP y heartbeat/comandos del Backend inspeccionado. El perfil Lite adapta topics
para verificar el broker existente y no equivale a integración Backend completa.
La telemetría y la lista de puertos recon requieren completar su contrato Backend.
Los documentos de auditoría/resultados anteriores conservan evidencia histórica;
la validación 1.1.0 enlazada arriba describe esta revisión y su placa real.
