# Verificación de frontend NG-Edge

Fecha: **16 de noviembre de 2026**. Esta verificación corresponde a los clientes y contratos de consumo; no a una nueva implementación del backend.

## Resultados comprobados

| Comprobación | Resultado |
| --- | --- |
| Contratos y ejemplos compartidos | 34 pruebas aprobadas. |
| Pruebas web | 224 pruebas aprobadas en 47 archivos. |
| Compilación web de producción | Correcta, sin aumento de los presupuestos del proyecto. |
| Unitarias Android | 49 aprobadas: 16 de integración HTTP anterior, 13 de infraestructura y 20 de contratos Edge. |
| APK debug y APK de pruebas | Compilados correctamente. |
| Lint Android | 0 errores; 526 advertencias del proyecto, incluidas cadenas directas y otros avisos de estilo/accesibilidad. |
| Flujo nuevo en emulador | Recorrido Edge aprobado sin backend. |
| Verificación visual web | Inventario, TCP, DNS, reconocimiento individual por puerto y descarga PCAP de ejemplo comprobados. |

Los logs y XML se conservan en **resultados/**. La ejecución directa de instrumentación informa OK (4 tests): tres recorridos de cliente completados y la prueba histórica de backend omitida intencionalmente, como se explica más abajo.

## Qué verifican las pruebas

### Contratos compartidos

Se validan los ocho JSON Schemas y ejemplos válidos/incompatibles. Se comprueban versión, campos por vector, límites, estados frente a verdict, diez resultados de demostración, archivo PCAP vacío y coincidencia de fixtures entre web y Android.

### Web

Se ejecuta la suite existente junto con las nuevas pruebas. Estas verifican compatibilidad de ESP32, tipos desconocidos, manifiesto, señales de disponibilidad, capacidades, segmentos, destinos, puertos, duración y expectativas DNS/TLS.

También verifican correlación, repetición y retroceso de eventos, enriquecimiento de evidencia posterior al estado terminal, conservación de diagnósticos inconclusos y hash PCAP. Las pruebas HTTP confirman que no se envían registros ni ejecuciones sin manifiesto compatible y que un 404 no se transforma en éxito.

Los avisos de jsdom sobre Canvas pertenecen a las vistas de topología existentes; no provocaron fallos en las 224 pruebas.

### Android

EdgeContractsTest utiliza los mismos fixtures de assets que la demostración. Comprueba el contrato, la política de preparación, resultados por puerto, NXDOMAIN esperado, certificado no verificado esperado, secuencias y hash.

EdgeFrontendFlowTest abre MainActivity en demostración y recorre la sección Edge: selección de sonda y destino, TCP_CONNECT, LIMITED_RECON, DNS_CHECK, TLS_CHECK y PCAP. Comprueba resultados, observaciones por puerto, recreación de actividad, conservación del resultado y rechazo de un nodo inactivo.

Las pruebas HTTP con MockWebServer utilizan respuestas simuladas dentro del test, no un servidor del producto. Las pruebas de las pantallas previas permanecen disponibles. La prueba **BackendFlowTest** de la entrega anterior se omite por defecto porque requiere un servidor, PostgreSQL, EMQX y simulador; no se habilitó para esta actualización de frontend.

## Reproducir sin backend

### Schemas

Desde contracts:

~~~powershell
npm ci
npm test
npm run sync
~~~

### Web

Desde frontend:

~~~powershell
npm ci
npm test -- --watch=false
npm run build
~~~

### Android

Desde frontend/Android-Final, con SDK y Java configurados:

~~~powershell
.\gradlew.bat assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug --console=plain
.\gradlew.bat connectedDebugAndroidTest --console=plain
~~~

Para ejecutar solamente el flujo nuevo:

~~~powershell
.\gradlew.bat connectedDebugAndroidTest '-Pandroid.testInstrumentationRunnerArguments.class=com.example.frontend.EdgeFrontendFlowTest' --console=plain
~~~

También se comprobó la ejecución directa mediante adb tras instalar los dos APK, para conservar las capturas privadas de la aplicación después de la prueba. El emulador utilizado fue Android 17 / API 37.

## Revisión visual

Se verificó la vista web en escritorio y con una anchura de 304 px. Se corrigió el contraste del contenedor sobre el tema general y el tamaño mínimo de las columnas de resultados. La anchura del contenido quedó igual a la del viewport, sin desbordamiento horizontal general. La tabla conserva su desplazamiento interno.

Se descargó el PCAP de ejemplo desde el navegador y la interfaz confirmó SHA-256 antes de guardar. El archivo contiene solo un encabezado de 24 bytes, no tráfico real.

Las capturas se encuentran en **capturas/**. Las de Android proceden de la prueba instrumentada. No son evidencia de pruebas físicas de red.

## Integridad del alcance

Se comprobó que las carpetas backend, firmware y NetGuard-ADR no presentan cambios respecto del repositorio. Además, se compararon **134 archivos** de la copia de backend incluida en Android-Final contra el ZIP de fuentes de la entrega anterior: sin modificaciones.

No se instalaron ni iniciaron PostgreSQL, EMQX o servicios nuevos del backend para esta entrega. Los servicios usados para verificar fueron el servidor de desarrollo web y el emulador Android.

## Límites de la validación

- No se probó una Orange Pi ni un ESP32 físico.
- No se comprobó persistencia nueva, evaluación en servidor, ingesta MQTT, carga HTTPS desde sondas ni autorización de descarga en un backend nuevo.
- Las rutas y DTO Edge son propuestas pendientes de acuerdo, no endpoints implementados por esta entrega.
- El harness reproduce estados y datos del cliente; no sustituye la prueba integral de la épica.
- Las comprobaciones de interfaz no autorizan por sí solas una auditoría. El servidor debe validar nuevamente políticas, capacidades e identidad.
- La comprobación PCAP reconoce los bytes mágicos iniciales y el hash; no analiza todos los paquetes ni acredita procedencia física.
- La ventana de 200 ejecuciones pertenece a la memoria del cliente, no a un historial nuevo persistente.

El paso de aceptación con el backend debe realizarse cuando Backend y Firmware confirmen el contrato. Se documenta en [README.md](README.md) y en [contracts/README.md](../../contracts/README.md).
