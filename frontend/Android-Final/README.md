# Cliente Android de Netguard Framework

Aplicación nativa para Android 10/API 29 o posterior. Permite acceder al backend, administrar infraestructura, registrar sondas y consultar o ejecutar auditorías NG-Edge. Utiliza Java, AndroidX, Material Components, Retrofit, OkHttp y Gson.

## Conectar al servidor

1. Prepara el [backend](../../backend/README.md) y abre **Configurar servidor** en la pantalla de acceso.
2. En el emulador Android estándar, usa `http://10.0.2.2:3000`. En un teléfono físico, utiliza la IP o dominio del servidor accesible desde su red.
3. Pulsa **Probar conexión**, guarda la dirección e inicia sesión con un operador.
4. En **Auditoría Edge**, selecciona una sonda activa, un activo registrado y un vector compatible.

La dirección admite HTTP/HTTPS y el sufijo `/api/v1/`; la aplicación deriva la ruta WebSocket `/ws`. HTTPS exige un certificado aceptado por Android. Cambiar de servidor cierra la sesión y desconecta el WebSocket.

Los vectores disponibles dependen del servidor y de las capacidades reales de la sonda. La creación del caso y su ejecución son peticiones independientes y conservan el vector explícito. Ante una respuesta perdida, revisa el historial antes de reenviar una orden.

Las descargas PCAP comprueban estado `VERIFIED`, tamaño máximo de 5 MiB, cabecera y SHA-256 antes de abrir el selector de destino. La demostración usa datos locales; para realizar auditorías reales se necesita una sonda disponible.

## Compilar y probar

Abre esta carpeta en Android Studio. El proyecto utiliza SDK 35, Gradle 9.4.1, Android Gradle Plugin 9.2.1 y JDK 21 para Gradle; la compatibilidad del código Java es 17. Configura la ruta del SDK en `local.properties`, que no se versiona.

Desde esta carpeta, en Linux/macOS:

```sh
sh gradlew :app:testDebugUnitTest :app:assembleDebug :app:lintDebug
```

En Windows, usa `gradlew.bat` con los mismos argumentos. El APK de depuración se genera en `app/build/outputs/apk/debug/app-debug.apk`.

## Integración en laboratorio

La variante `qa` utiliza un identificador de aplicación diferente para conservar los datos de la app principal:

```sh
sh gradlew :app:assembleQa :app:assembleQaAndroidTest -PnetguardTestBuildType=qa
```

Las pruebas instrumentadas del backend real son optativas y requieren `runLiveBackendTests=true`, URL, nodo y credenciales de un operador temporal. Consulta sus parámetros en [LiveBackendFlowTest.java](app/src/androidTest/java/com/example/frontend/LiveBackendFlowTest.java). Utiliza una base y un broker aislados.

[probe-simulator.cjs](verification/probe-simulator.cjs) es una herramienta externa al APK; exige `NETGUARD_TEST_LAB=1`, certificados y credenciales temporales. Una sonda simulada permite comprobar transporte y contratos; la ejecución física debe verificarse con el firmware y hardware correspondientes.

## Versión 1.2: marca y diseño

El nombre de la aplicación instalada, la pantalla de acceso, el encabezado y el pie muestran **Netguard Framework**. La pestaña móvil se llama **Auditoría Edge**. Se conserva `com.example.frontend` como identificador para mantener la continuidad de instalación y los datos de la aplicación.

Auditoría Edge agrupa conexión, inventario, preparación e historial en tarjetas con el fondo, bordes, texto y acento cian del resto de la aplicación. `edge_styles.xml` concentra los estilos de paneles, títulos y botones; `EdgeFragment.java` aplica los mismos colores a los elementos creados dinámicamente. Se conservan los identificadores de controles y la lógica de auditorías existente.

La entrega local de depuración está en [Netguard-Framework-1.2.apk](entrega/Netguard-Framework-1.2.apk), con `versionCode = 3`. Su archivo `.sha256` permite comprobar la integridad. La carpeta `entrega` no se versiona: al clonar el repositorio hay que volver a compilar o copiar el APK. Las entregas anteriores se conservan como respaldo.

Consulta el [detalle de la actualización visual](../ACTUALIZACION_VISUAL.md).
