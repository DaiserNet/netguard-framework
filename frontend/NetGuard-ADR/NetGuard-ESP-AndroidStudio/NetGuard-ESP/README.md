# NetGuard-ESP · Android

Aplicación Android nativa en Java y XML que reproduce las seis secciones del front Angular proporcionado: acceso, Dashboard, Topología, Nodos ESP32, Casos de prueba, Eventos en vivo e Historial. Conserva la paleta oscura, la navegación superior, los textos, las tarjetas y los flujos principales, con distribución vertical para teléfono. La pantalla de acceso conserva el formulario blanco del original. No usa una WebView ni necesita ejecutar Angular.

## Abrir y ejecutar

1. Abrir esta carpeta `FrontEnd` en Android Studio y sincronizar Gradle.
2. Usar el JDK integrado de Android Studio (Java 21), SDK 35 y un dispositivo o emulador con Android 10 (API 29) o posterior.
3. Ejecutar la configuración `app`.
4. Para revisar la interfaz sin backend, pulsar **Explorar demostración local** en el acceso. No se necesitan credenciales. El pie de pantalla identifica este modo y sus datos simulados.
5. Para el acceso real se requieren el backend existente y credenciales válidas. Los errores de conexión no se sustituyen por resultados de éxito simulados.

El APK de depuración está en `app/build/outputs/apk/debug/app-debug.apk` y en la carpeta de entrega. Es instalable para desarrollo; para distribución se requiere la firma de publicación del equipo.

## Infraestructura · HU-019 / alcance front de HU-020

En **Topología → + Nueva infraestructura**:

- Nombre de infraestructura, alias del host, tipo **Servidor / Host** y acción editable.
- Editor JSON con copiar/pegar mediante las acciones de selección de Android.
- Validación estricta de objeto JSON; exige `host`, `dirIp`, `mask` y `gateway` como cadenas no vacías. Comprueba IPv4 y máscara contigua. Conserva objetos, arreglos y propiedades adicionales.
- **Copiar payload JSON** genera el objeto propuesto para el futuro contrato.
- **Guardar borrador local** conserva el equipo en almacenamiento privado del dispositivo, separado por nombre de operador. Sobrevive al cierre de la aplicación. No representa un registro en base de datos del servidor.
- Los equipos de una misma infraestructura se agrupan en Topología, aparecen como activos seleccionables y pueden inspeccionarse. Las relaciones `PERTENECE_A` representan pertenencia local, no conectividad física descubierta.
- Las tarjetas locales permiten consultar y copiar el JSON o eliminar el borrador con confirmación. Se evita repetir un alias dentro de la misma infraestructura (sin distinguir mayúsculas).
- El formulario conserva los campos al recrear la actividad, por ejemplo al girar la pantalla.

Payload exportado de ejemplo:

```json
{
  "idAccion": "REGISTER_INFRA",
  "alias": "Servidor de archivos",
  "config": {
    "host": "srv-01",
    "dirIp": "192.168.10.20",
    "mask": "255.255.255.0",
    "gateway": "192.168.10.1",
    "infraestructura": "Laboratorio principal",
    "tipoNodo": "Servidor"
  }
}
```

`REGISTER_INFRA` es un valor inicial editable. `config.infraestructura` y `config.tipoNodo` son metadatos propuestos para conservar los campos del formulario dentro de la forma solicitada `{ idAccion, alias, config }`. El equipo deberá confirmar esos nombres y el valor de acción antes de conectar `/register/infra`.

**No se creó un endpoint `/register/infra`, no se implementó backend ni base de datos remota, no se envían los borradores a ningún servidor y no se modificó ningún archivo TypeScript del front original.** El formulario indica explícitamente que son borradores pendientes de integración. Los criterios de HU-020 sobre registro remoto, conexiones definitivas y devolución del servidor quedan para esa fase.

## Otras pantallas y correcciones

- Navegación por las seis pestañas originales. Se retiró la barra inferior inválida de seis elementos del proyecto base.
- Dashboard con mapa, selección de origen/caso compatible, nodos, seguimiento de simulación y acceso a eventos. La simulación está limitada al modo de demostración.
- Mapa con ajuste a pantalla, zoom, arrastre, selección accesible mediante lista e inspección. El resaltado calcula una ruta real del grafo; no marca todas las conexiones cuando falta un extremo.
- Inventario con búsqueda por identificador, IP o segmento, detalle y estado vacío.
- Casos de prueba con validación de puerto, catálogo y persistencia local de los casos creados en demostración.
- Eventos con búsqueda, filtros PASS/FAIL/ERROR, ventana de tiempo y limpieza de sesión.
- Historial con nodo, resultado, fechas locales, tamaño de página y paginación. Detalle de casos, ejecuciones y evidencias de la respuesta existente. En demostración no se inventan evidencias de dispositivos físicos.
- Protección de callbacks cuando se destruyen las vistas, limpieza de tareas y diálogos, reutilización del cliente WebSocket y marcas de tiempo UTC.

## Configuración futura del servidor

Los clientes HTTP/WebSocket ya estaban presentes en el proyecto base. En el emulador apuntan a `http://10.0.2.2:3000/api/v1/` y `ws://10.0.2.2:3000/ws`, equivalentes al localhost del equipo anfitrión. Para un teléfono físico el equipo deberá configurar una dirección accesible desde su red en `data/api/ApiClient.java`. Las rutas existentes se conservan en `NetGuardApiService.java`; no se añadió una ruta de infraestructura.

## Verificación

Compilación y análisis:

```powershell
$env:JAVA_HOME='C:\Program Files\Android\Android Studio\jbr'
.\gradlew.bat assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug --offline --console=plain
```

En una instalación nueva puede omitirse `--offline` para descargar dependencias. Las versiones de Gradle y del plugin Android se conservaron del proyecto proporcionado.

Pruebas de dispositivo (APK de pruebas incluido por Gradle):

```powershell
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r -t app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w com.example.frontend.test/androidx.test.runner.AndroidJUnitRunner
```

Se incluyen 13 pruebas unitarias de validación/serialización y pruebas instrumentadas de pantallas, modal, datos inválidos, duplicados, tipos, portapapeles, recreación, persistencia, búsqueda, filtros, detalles y acceso de demostración. Las pruebas instrumentadas usan las actividades y sus manejadores de clic, evitando APIs ocultas de inyección de Espresso incompatibles con la imagen API 37 disponible. Las capturas se guardan en el almacenamiento externo privado de la app, carpeta `verification`.

La verificación local no sustituye pruebas de aceptación en los dispositivos finales ni pruebas de integración con el backend pendiente. Lint puede informar advertencias de textos directos, accesibilidad o estilo heredadas de los layouts; el criterio comprobado es cero errores de compilación y de lint.
