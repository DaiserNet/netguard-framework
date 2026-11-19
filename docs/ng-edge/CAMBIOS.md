# Índice técnico de cambios de frontend

La documentación funcional está en [README.md](README.md). Este índice permite localizar y mantener cada pieza sin interpretar las historias de backend como trabajo ya realizado en el servidor.

## Web

Las rutas siguientes parten de **frontend/**.

| Archivo o carpeta | Cambio | Motivo |
| --- | --- | --- |
| src/app/features/edge/edge.models.ts | Tipos, normalización de nodos, comprobación del manifiesto y snapshots, políticas del formulario, disponibilidad, reducción de eventos y verificación PCAP. | Separar reglas del cliente de componentes visuales y del transporte. |
| src/app/features/edge/edge-api.service.ts | Adaptador HTTP con rutas propuestas centralizadas y operaciones condicionadas al manifiesto. | Poder conectar el backend sin reemplazar la pantalla o utilizar endpoints ficticios como si ya existieran. |
| src/app/features/edge/edge.store.ts | Estado de página, demostración, registro temporal, creación/despacho preparado, recepción de eventos, refresco y descarga. | Mantener separados datos de ejemplo y sesión real. |
| src/app/features/edge/edge-page.component.ts | Coordinación de formularios, filtros, capacidades y escenarios. | Mostrar controles apropiados para cada vector. |
| src/app/features/edge/edge-page.component.html | Inventario, registro, pruebas, seguimiento, observaciones y evidencia. | Cubrir el recorrido del operador. |
| src/app/features/edge/edge-page.component.scss | Diseño oscuro y adaptable; tablas desplazables y elementos sin ancho mínimo que desborde la página. | Mantener legibilidad en escritorio y anchuras pequeñas. |
| src/app/features/edge/edge.models.spec.ts | Pruebas de compatibilidad, disponibilidad, validación, resultados, secuencias e integridad. | Detectar regresiones de interpretación y solicitudes incompatibles. |
| src/app/features/edge/edge-api.service.spec.ts | Pruebas de bloqueo previo, 404, versión y fallo parcial de despacho. | Garantizar que el servidor pendiente no se presenta como compatible. |
| src/app/features/edge/edge-fixtures.generated.ts | Fixture generado para pruebas. | Comprobar los mismos escenarios que Android sin incluir un mock de backend en producción. |
| public/edge-demo/ | JSON y PCAP vacío compartidos. | Explorar la interfaz sin servicios externos. |
| src/app/app.routes.ts | Ruta lazy /edge protegida por el guard existente. | Integrar la nueva sección sin cargarla en todas las pantallas. |
| src/app/app.html | Enlace NG-Edge y nombre Sondas para inventario general. | Hacer visible el soporte heterogéneo. |
| src/app/features/auth/pages/login-page/login-page.component.ts | Texto de entrada a demostración actualizado. | La demostración ya permite recorrer más que el formulario original. |
| src/app/core/api/api.config.ts | resolveApiConfig y selección de origen en producción. | Preparar REST/WS para despliegue con proxy y cumplir las pruebas de configuración existentes. |
| src/app/features/nodes/models/node.model.ts | deviceType, agentVersion y capabilities opcionales. | No romper DTO de ESP32 anteriores. |
| src/app/features/nodes/data-access/nodes-api.service.ts | Lectura de snake_case y camelCase y conservación de información opcional. | Compatibilidad entre inventario previo y ampliado. |
| src/app/features/nodes/pages/nodes-page/nodes-page.component.html | Identificación heterogénea y campos de agente/capacidades. | Evitar presentar a toda sonda como ESP32. |
| src/index.html | Idioma del documento a español. | Coherencia de accesibilidad con el contenido. |
| package.json y package-lock.json | Tipos de Node para las pruebas de criptografía. | Usar Web Crypto real en el test de hash; no altera las dependencias de ejecución de la aplicación. |
| tsconfig.spec.json | Tipos de Node solo para tests. | Compilar las importaciones del verificador criptográfico de pruebas. |

## Android

Las rutas siguientes parten de **frontend/Android-Final/**.

| Archivo o carpeta | Cambio | Motivo |
| --- | --- | --- |
| app/src/main/java/com/example/frontend/data/edge/EdgeContracts.java | Normalización, validadores, disponibilidad, DTO de prueba, reducción de snapshots y SHA-256. | Reproducir los criterios de cliente de web sin incorporar un evaluador del servidor. |
| app/src/main/java/com/example/frontend/data/edge/EdgeApiService.java | Interfaz Retrofit para las rutas preparadas. | Centralizar la conexión pendiente. |
| app/src/main/java/com/example/frontend/ui/edge/EdgeViewModel.java | Estado de sesión, formularios, demostración, peticiones, seguimiento, lectura acotada y operaciones de archivo. | Sobrevivir a recreaciones de actividad y sacar la lectura/hash del hilo de interfaz. |
| app/src/main/java/com/example/frontend/ui/edge/EdgeFragment.java | Controles nativos, filtros, selección, observaciones y selector de documentos. | Ofrecer el recorrido Edge dentro de la app existente. |
| app/src/main/res/layout/fragment_edge.xml | Estructura vertical de la sección. | Mantenerla utilizable en teléfono. |
| app/src/main/res/values/ids_edge.xml | ID propio para recordar la selección aplicada a cada spinner. | Evitar restablecer una selección pendiente durante el tick de disponibilidad. |
| app/src/main/assets/edge-demo/ | Los mismos fixtures y bytes que web. | Consistencia de demostración y pruebas. |
| app/src/main/java/com/example/frontend/data/api/ApiClient.java | Creación del servicio Edge usando el Retrofit y el servidor configurado existentes. | Reutilizar token, tiempos de espera y comportamiento de red. |
| app/src/main/java/com/example/frontend/data/model/Esp32Node.java | Tipo, agente y capacidades opcionales; alias ipAddress. | Compatibilidad del inventario anterior. |
| app/src/main/java/com/example/frontend/ui/nodes/NodeAdapter.java | Tipo de dispositivo en la tarjeta. | Distinguir sondas heterogéneas sin sustituir el adaptador heredado. |
| app/src/main/java/com/example/frontend/ui/main/MainActivity.java | Séptima página NG-Edge. | Conservar las seis posiciones previas. |
| app/src/main/res/layout/activity_main.xml | Nuevo botón horizontal de navegación. | Acceso a la sección sin alterar el contenido existente. |
| app/src/test/java/com/example/frontend/EdgeContractsTest.java | Pruebas con fixtures de assets. | Contrastar contratos, políticas, resultados y PCAP sin Android ni backend real. |
| app/src/androidTest/java/com/example/frontend/EdgeFrontendFlowTest.java | Recorrido de formularios, cinco vectores, recreación y nodo inactivo. | Verificar el flujo de cliente en emulador sin servicios de servidor. |
| app/build.gradle.kts | Assets de demostración disponibles como recursos de pruebas unitarias. | Evitar copias distintas de ejemplos para Java y web. |

No se añadieron permisos generales de almacenamiento. La descarga utiliza CreateDocument y ContentResolver. No se sustituyeron los enums ni los flujos antiguos de casos por los vectores Edge.

## Contratos y documentación

**contracts/ng-edge/v1/** contiene ocho JSON Schemas, ejemplos válidos/incompatibles, diez escenarios y un PCAP vacío. Los identificadores de schema son referencias de contrato; no se necesita resolver netguard.local en la red.

**contracts/scripts/sync-clients.mjs** sincroniza fixtures y el módulo generado de pruebas. **contracts/test/contracts.test.mjs** valida schemas y detecta desviaciones. package.json/package-lock.json fijan sus dependencias de verificación; node_modules está excluido.

**docs/ng-edge/** contiene esta documentación, guía de uso, matriz de historias, referencias de conexión, resultados y capturas. Los README de entrada enlazan este directorio.

## Decisiones importantes

1. **No hay servidor provisional dentro de las aplicaciones.** La demostración sustituye datos del cliente, no endpoints reales.
2. **Compatibilidad explícita.** Antes del manifiesto solo se consulta el inventario anterior y se preparan/exportan datos. No se amplían silenciosamente POST antiguos.
3. **Política de lectura conservadora.** Sin capacidades declaradas, un nodo no recibe funciones Edge por inferencia. Sin señal reciente no se prepara una nueva orden.
4. **Evaluación externa.** Los clientes conservan diagnósticos y muestran el verdict recibido; no convierten timeout/RST/NXDOMAIN/certificado inválido en conclusiones propias.
5. **Resultados correlacionados.** Una ejecución tiene identidad y secuencia. Las actualizaciones fuera de orden o de otra correlación no reemplazan su estado.
6. **Evidencia posterior al resultado.** Puede incorporarse metadata PCAP después de COMPLETED/ERROR con secuencia mayor, sin cambiar el estado ni el verdict terminal.
7. **Fallo parcial visible.** La creación del caso y el despacho son pasos distintos; una caída entre ambos deja una explicación con testId.
8. **Archivos acotados.** No se siguen URLs de telemetría ni se guardan bytes antes de verificar tamaño y hash.
9. **Persistencia definida.** La ventana de 200 ejecuciones es memoria del cliente; no se presenta como historial remoto permanente.
10. **Herencia conservada.** NetGuard-ADR y las carpetas de backend/firmware permanecen sin cambios.

## Mantenimiento

Si el backend propone otra ruta, empieza por EdgeApiService y EDGE_ROUTES en web y por EdgeApiService.java en Android. Si cambia el JSON, actualiza schemas, validadores y fixtures. Ejecuta primero la sincronización, luego las tres familias de pruebas: contratos, web y Android.

No edites directamente los ejemplos copiados a cada cliente o el archivo TypeScript generado. Modifica su origen en contracts y ejecuta npm run sync.
