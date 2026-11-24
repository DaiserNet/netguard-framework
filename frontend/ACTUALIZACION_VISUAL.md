# Actualización de marca y Auditoría Edge

Fecha: 23 de noviembre de 2026.

## Qué cambia para el usuario

La web y la aplicación Android muestran **Netguard Framework**. Se actualizan el encabezado, el pie, la pantalla de acceso, el título del navegador y el nombre que Android muestra para la aplicación instalada. La versión móvil pasa a 1.2, código 3.

Auditoría Edge adopta el tema oscuro con acentos cian y la jerarquía visual del resto del panel. La información se organiza en tarjetas: conexión y estado, inventario de sondas, preparación de auditorías, historial y resultados. Los botones principales destacan la ejecución; los secundarios permiten actualizar y consultar. Los estados de sondas e historial web se muestran en etiquetas compactas. En Android, la pestaña se llama también Auditoría Edge.

En la web, el formulario conserva dos columnas cuando hay espacio y se apila en pantallas pequeñas. Las tablas tienen desplazamiento horizontal propio. El encabezado admite la nueva marca sin ensanchar la página. En Android el nombre permite hasta dos líneas y los formularios se organizan verticalmente.

## Cambios técnicos

- **Marca web:** `app.html`, `app.ts`, `app.spec.ts` e `index.html` contienen la nueva marca. El documento declara idioma español.
- **Compilación web:** el paquete npm es `netguard-framework.client`; el proyecto Angular es `NetguardFramework.Client`. `angular.json`, el archivo de dependencias y el Dockerfile usan los nuevos nombres. La salida es `dist/NetguardFramework.Client/browser`.
- **Tema web:** `dashboard-theme.scss` incluye `app-edge-page` entre las pantallas que usan los colores compartidos. La plantilla y el SCSS de Edge usan esos colores para tarjetas, controles, tablas, etiquetas y evidencias; el encabezado reutiliza el componente de iconos.
- **Marca Android:** `strings.xml` define el nombre visible y el título. Los diseños de acceso y pantalla principal, además de `MainActivity.java`, actualizan los pies y la etiqueta de navegación. Se mantiene el identificador de aplicación existente.
- **Diseño Android:** `fragment_edge.xml` agrupa los controles en paneles y mantiene sus IDs. `edge_styles.xml` centraliza paneles, títulos y botones; `EdgeFragment.java` unifica los elementos que se crean dinámicamente con los recursos de color existentes.
- **Entrega:** `app/build.gradle.kts` define la versión 1.2/código 3. El APK de depuración está en `Android-Final/entrega/Netguard-Framework-1.2.apk`.

## Alcance y compatibilidad

La actualización se limita a `frontend`, incluida la aplicación activa de `Android-Final`. Los contratos de API, las direcciones configuradas, autenticación, eventos WebSocket, validaciones, descarga PCAP y ejecución de auditorías conservan su lógica. Backend, firmware y contratos compartidos permanecen intactos. Las copias históricas y entregas anteriores se conservan; el cambio de marca se aplica al código activo y a las nuevas compilaciones.

## Verificación

La web se revisó visualmente en escritorio (1280 × 860) y móvil (390 × 844), con el modo demostración. Las pruebas y compilaciones se ejecutaron localmente; el resumen de resultados de esta actualización se conserva en `Android-Final/verification/ACTUALIZACION_VISUAL.json`. El informe anterior `RESULTADOS.json` corresponde a la versión 1.1 y conserva sus resultados históricos.

La comprobación visual y funcional utiliza datos de demostración. Esta actualización de presentación no vuelve a certificar la integración con un backend o una sonda física.

## Cómo reproducir

Desde `frontend`:

```sh
npm test -- --watch=false
npm run lint
npm run build
```

Desde `frontend/Android-Final`, con JDK 21 y SDK Android configurados:

```sh
./gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintDebug
./gradlew :app:assembleQa :app:assembleQaAndroidTest -PnetguardTestBuildType=qa
```

En Windows se utiliza `gradlew.bat`. Los comandos de depuración y QA se ejecutan por separado porque la propiedad `netguardTestBuildType` selecciona la variante que se instrumenta. La variante QA usa otro identificador para conservar los datos de la aplicación principal.
