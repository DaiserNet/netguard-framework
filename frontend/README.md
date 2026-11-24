# Cliente web de NetGuard

Aplicación Angular para iniciar sesión, administrar la topología, registrar sondas y consultar auditorías. La vista NG-Edge permite seleccionar activos registrados, despachar vectores compatibles, seguir resultados y descargar evidencias PCAP verificadas.

Tecnologías: Angular, TypeScript, RxJS, Cytoscape.js, SCSS y Vitest.

## Ejecutar

Con el backend preparado según su [guía](../backend/README.md), ejecuta desde la raíz:

```sh
npm ci --prefix frontend
npm run start:frontend
```

Abre `http://localhost:4200` e inicia sesión con un operador del backend. Las llamadas REST usan `/api/v1` y los eventos usan `/ws`. [proxy.conf.json](proxy.conf.json) dirige ambas rutas a `127.0.0.1:3000`; si el servidor cambia, actualiza ambos destinos y reinicia Angular. El [Nginx de producción](nginx.conf) realiza el proxy hacia el backend.

## Auditorías y evidencias

Los destinos proceden de activos registrados en la topología. Un borrador local del mapa no registra automáticamente un activo. La sonda debe estar activa y declarar capacidades compatibles; el servidor y el inventario del firmware aplican sus propias validaciones.

Crear un caso y ejecutarlo son operaciones separadas: `POST /api/v1/test-cases` y `POST /api/v1/test-cases/{id}/execute`. El cliente envía el vector explícitamente en ambas, porque el caso persistido puede utilizar un alias más general. Si se pierde una respuesta de despacho, consulta el historial antes de repetir la orden.

El seguimiento combina eventos WebSocket con consultas a `/api/v1/audits/history` y al detalle de la ejecución. La descarga PCAP exige estado `VERIFIED`, tamaño de hasta 5 MiB, cabecera válida y SHA-256 coincidente. La verificación web necesita Web Crypto: utiliza HTTPS o localhost.

## Compilar y comprobar

```sh
npm run build:frontend
npm run test:frontend
npm run lint:frontend
```

La compilación genera `frontend/dist/NetGuard-ESP.Client/browser`. Estos comandos se ejecutan desde la raíz del repositorio.

## Pruebas de integración

[check-backend-integration.cjs](scripts/check-backend-integration.cjs) comprueba el flujo con backend, PostgreSQL y MQTT reales y una sonda simulada. Requiere un laboratorio aislado, `NETGUARD_TEST_LAB=1`, URL de API (`NETGUARD_TEST_API`), URL MQTT, certificados (`NETGUARD_TEST_CERT_DIR`), credenciales MQTT de prueba y `NETGUARD_SMOKE_OPERATOR_PASSWORD` para el operador `smoke-bootstrap`. Sus dependencias de ejecución proceden del backend.

El script crea datos de prueba. La integración del cliente no sustituye las pruebas del firmware en hardware físico. Los contratos comunes están en [contracts/](../contracts/README.md) y la app móvil tiene su [propia guía](Android-Final/README.md).
