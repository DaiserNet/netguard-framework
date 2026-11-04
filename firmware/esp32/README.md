# NetGuard Micro — ESP32 / ESP-IDF 6.1.0

Versión preparada **1.1.1**: [revisión de HU-005, cambios y plan de prueba física](docs/HU005_REVISION_2026-11-03.md).
Incluye pruebas host y compilación; no se ha cargado ni validado físicamente esta revisión.

Antecedente **1.1.0**, compilado y probado en ESP32 físico con registro HTTP
real y MQTT5/mTLS del perfil backend. Ver la
[validación física y matriz de historias](docs/VALIDACION_FISICA_2026-11-02.md)
para cambios, evidencias, límites y comandos Linux. El consumidor de telemetría,
evaluación y cierre de auditorías del backend sigue pendiente.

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
