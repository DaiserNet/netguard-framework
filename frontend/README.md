# Cliente web de Netguard Framework

Aplicación Angular para iniciar sesión, administrar la topología, registrar sondas y consultar auditorías. La vista Auditoría Edge permite seleccionar activos registrados, despachar vectores compatibles, seguir resultados y descargar evidencias PCAP verificadas.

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

La compilación genera `frontend/dist/NetguardFramework.Client/browser`. Estos comandos se ejecutan desde la raíz del repositorio.

## Pruebas de integración

[check-backend-integration.cjs](scripts/check-backend-integration.cjs) comprueba el flujo con backend, PostgreSQL y MQTT reales y una sonda simulada. Requiere un laboratorio aislado, `NETGUARD_TEST_LAB=1`, URL de API (`NETGUARD_TEST_API`), URL MQTT, certificados (`NETGUARD_TEST_CERT_DIR`), credenciales MQTT de prueba y `NETGUARD_SMOKE_OPERATOR_PASSWORD` para el operador `smoke-bootstrap`. Sus dependencias de ejecución proceden del backend.

El script crea datos de prueba. La integración del cliente no sustituye las pruebas del firmware en hardware físico. Los contratos comunes están en [contracts/](../contracts/README.md) y la app móvil tiene su [propia guía](Android-Final/README.md).

## Marca y presentación visual

La marca visible es **Netguard Framework** en el encabezado, el pie, el acceso y el título de la pestaña del navegador. El proyecto Angular se llama `NetguardFramework.Client` y el paquete npm `netguard-framework.client`; el Dockerfile utiliza la misma carpeta de salida de la compilación.

Auditoría Edge utiliza las variables compartidas de `src/dashboard-theme.scss`: fondo oscuro, superficies azul oscuro y acento cian. Sus encabezados, formularios, tarjetas, tablas y estados siguen la presentación del resto del panel. En pantallas estrechas las columnas se apilan y las tablas se desplazan dentro de su contenedor.

Estos cambios ajustan la presentación. Conservan las rutas de navegación, peticiones REST, eventos WebSocket y validaciones existentes. Los detalles de esta actualización están en [ACTUALIZACION_VISUAL.md](ACTUALIZACION_VISUAL.md).
