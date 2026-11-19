# Verificación · 4 de noviembre de 2026

Entrega: `frontend/Android-Final`. La versión `frontend/NetGuard-ADR`, el frontend Angular y el backend original se conservaron sin modificaciones (comprobado con Git).

## Resultados

- APK debug compilado y APK de pruebas generado.
- Android: 29 pruebas unitarias aprobadas: 13 de infraestructura y 16 de contratos HTTP/Gson, direcciones de servidor, errores y registro remoto con MockWebServer.
- Lint Android: 0 errores; 442 advertencias de estilo, textos directos y otros puntos del proyecto, sin bloquear la compilación.
- Emulador Android 17 / API 37: 3 pruebas instrumentadas aprobadas, 0 fallos y 0 omisiones en la ejecución final con `runBackendTests=true`.
- Backend: 12 suites, 95 pruebas unitarias aprobadas. Recompilación repetida y arranque mediante `Start-Backend.ps1 -SkipInstall` comprobados.
- PostgreSQL: las 13 migraciones se aplicaron correctamente en una base aislada `netguard_android`.
- Estado real de la API durante la integración: backend `up`, database `up`, mqtt `up`.

## Recorrido de integración real

`BackendFlowTest` se ejecutó en el emulador contra NestJS y PostgreSQL, con EMQX y el simulador MQTT incluido en el backend. Comprueba:

1. Alta de un operador QA e inicio de sesión usando el formulario Android y el token real.
2. Registro de segmento, activo y relación de pertenencia mediante la API; presencia del activo y la relación en la topología remota.
3. Separación de los borradores locales de la sesión real.
4. Registro y consulta de la sonda `esp32-test-001`; creación y consulta del caso de prueba.
5. Envío de una orden MQTT, respuesta de la sonda simulada y recepción de `execution:completed` mediante el WebSocket real.
6. Resultado PASS, última ejecución COMPLETED, resumen de historial y una evidencia persistida en PostgreSQL.
7. Invalidación de la sesión ante una respuesta HTTP 401 por token inválido.

Las otras dos pruebas instrumentadas recorren las pantallas de demostración, validaciones, búsquedas, filtros, detalles, modal de infraestructura, recreación de actividad y persistencia local. Se ajustó la espera de sus capturas para evitar fallos transitorios de superficie del emulador.

## Alcance y estado local

No se probó una sonda ESP32 física ni un teléfono físico. El simulador devuelve resultados programados; la prueba valida el transporte y la integración, no una medición física de la red.

El backend no almacena el JSON completo de infraestructura: solo los campos admitidos por segmentos y activos y su relación. El JSON adicional puede exportarse desde Android. No se añadió un endpoint ficticio `/register/infra`.

Los filtros y la paginación del historial se realizan sobre la lista de campañas recibida del servidor. La fecha corresponde a la creación de la campaña.

Los datos QA se crearon en el proyecto Docker `netguard-android-final`, con PostgreSQL local en 55432. Las credenciales locales están en `backend/.env`, excluido del archivo de fuentes. Los certificados y claves locales también se excluyen. Consulta el README para iniciar o detener el backend.

Se desactivó la compilación incremental únicamente en `backend/tsconfig.build.json` de esta copia: Nest limpiaba `dist` pero TypeScript reutilizaba información incremental ubicada fuera de `dist`, por lo que un segundo build no reemitía el cliente Prisma. Se comprobó que los builds repetidos vuelven a generar ese cliente.

## Evidencia de verificación

- `TEST-com.example.frontend.BackendIntegrationTest.xml`: contratos de la app.
- `TEST-com.example.frontend.InfrastructureDraftTest.xml`: validación de infraestructura.
- `android-instrumentation.xml`: ejecución final de las 3 pruebas instrumentadas.
- `backend-jest.json`: resultados de las 95 pruebas del backend.
- `entrega/SHA256SUMS.txt`: hash del APK entregado.

APK SHA-256: `8430a1e28582717c17d429ce0aa7c6d3ba0dad189765cd345550c50bf235061c`.
