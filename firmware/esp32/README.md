# NetGuard Micro — ESP32 / ESP-IDF 6.1.0

Firmware incremental en `netguard_micro`, target real **esp32**.

- [Auditoría, mapa de red y diferencias Backend](docs/AUDITORIA.md)
- [Compilar, flashear, conectar AP y probar](docs/PRUEBAS.md)
- [Resultados y criterios de aceptación](docs/RESULTADOS.md)

Sólo se modifican archivos bajo firmware/esp32. El perfil principal sigue registro
HTTP y heartbeat/comandos del Backend inspeccionado. El perfil Lite adapta topics
para verificar el broker existente y no equivale a integración Backend completa.
La telemetría y la lista de puertos recon requieren completar su contrato Backend.
