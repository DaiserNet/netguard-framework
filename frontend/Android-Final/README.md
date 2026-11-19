> **Entrega de interfaz NG-Edge (16/11/2026):** el APK actualizado está en entrega/ng-edge/NetGuard-NG-Edge-debug.apk. La guía de los nuevos cambios está en [docs/ng-edge/README.md](../../docs/ng-edge/README.md). Los archivos originales de entrega/ se conservan como respaldo de la entrega anterior.

# NetGuard Android · versión integrada

Esta carpeta contiene la copia de la aplicación conectada al backend NestJS existente. `frontend/NetGuard-ADR` conserva la versión anterior sin cambios. No se modificaron el frontend Angular ni el backend original de la raíz.

El backend se ejecuta en una computadora o servidor con PostgreSQL y MQTT. Android consume su API HTTP y su canal WebSocket; no ejecuta el servidor dentro del teléfono. Se incluye una copia del backend en `backend/` para ejecutar esta entrega por separado.

## Usar la aplicación

1. Instala `entrega/NetGuard-Android-Final-debug.apk` en Android 10 o posterior, o abre esta carpeta en Android Studio y ejecuta `app`.
2. En el acceso pulsa **Configurar servidor**. Para el emulador usa `http://10.0.2.2:3000`. Para un teléfono usa la IP accesible del servidor, por ejemplo `http://192.168.1.50:3000`. Se acepta una URL terminada en `/api/v1/`, HTTPS y un prefijo de proxy inverso.
3. **Probar conexión** consulta el estado real del backend, PostgreSQL y MQTT. Guarda la dirección; HTTP y WebSocket se configuran juntos y la dirección persiste en el dispositivo.
4. Inicia sesión con un operador del backend. Con la copia y el script incluidos, las credenciales se encuentran en `backend/.env`, campos `OPERATOR_USERNAME` y `OPERATOR_PASSWORD`. El APK no incluye una contraseña fija.
5. **Explorar demostración local** conserva los datos simulados y borradores de la versión anterior. La sesión real utiliza datos del servidor.

El servidor debe escuchar en una interfaz accesible (`HOST=0.0.0.0` en el entorno de desarrollo incluido). El dispositivo necesita conectividad con el servidor y acceso al puerto de la API. `localhost` en un teléfono apunta al propio teléfono; `10.0.2.2` corresponde al equipo anfitrión del emulador estándar. Para cambiar de servidor, cierra sesión y abre la configuración desde el acceso.

El APK tiene firma de depuración. Para publicarlo se requiere la firma de distribución del equipo. Se conserva HTTP para el laboratorio; también se admite HTTPS con certificado válido.

## Ejecutar el backend incluido

Requisitos: Node.js 20 a 24, Docker Desktop iniciado y conexión para las descargas iniciales. Para compilar Android: Java 21, SDK 35 y el wrapper Gradle incluido.

Desde PowerShell, dentro de `frontend/Android-Final`:

```powershell
# API y PostgreSQL: acceso, inventario, topología, casos, historial y evidencia.
.\Start-Backend.ps1

# Agrega EMQX con certificados TLS para enviar órdenes a las sondas.
.\Start-Backend.ps1 -WithMqtt
```

El script crea `backend/.env` una sola vez con secretos aleatorios, instala dependencias, inicia servicios, aplica migraciones, compila y crea el operador inicial si la base no tiene usuarios. No sobrescribe un `.env` existente. Con dependencias ya instaladas se puede agregar `-SkipInstall`.

La API usa el puerto 3000. PostgreSQL queda limitado al equipo anfitrión en el puerto 55432; MQTT usa TLS en el puerto 8883. Los contenedores y el volumen usan el proyecto Compose `netguard-android-final`, separado de otros despliegues. La preparación TLS usa OpenSSL en PATH, `OPENSSL_BIN` o la instalación habitual de Git para Windows. Si ya tienes un backend, basta con configurar su dirección en Android; no necesitas iniciar esta copia.

Las ejecuciones desde Dashboard requieren MQTT habilitado y una sonda registrada, activa y autorizada en el broker. Para usar la sonda simulada del proyecto, en otra terminal:

```powershell
cd backend
npm run simulate:node
```

El simulador usa `esp32-test-001`, que debe estar registrado en el inventario. La prueba automatizada de integración lo registra. Sus mediciones son simuladas; no comprueban una red física.

`Ctrl+C` detiene la API o el simulador en su terminal. Para detener los contenedores conservando los datos:

```powershell
.\Stop-Backend.ps1
```

## Funciones conectadas

- Login mediante `auth/login`, lectura de `access_token`, envío de Bearer JWT e invalidación de sesión ante HTTP 401. Al salir se limpia el historial de eventos de la sesión.
- Inventario mediante `nodes` y topología mediante `topology`. La sesión real no mezcla borradores locales con los activos del servidor.
- Alta, consulta y ejecución de casos mediante `test-cases`. El objetivo ofrece sugerencias de los activos por nombre, IP e ID. Los errores del servidor se muestran al operador.
- Eventos mediante `/ws`, con los nombres reales `execution:dispatched`, `execution:completed` y `node:status`. Los resultados usan `verdict`; los eventos de una misma ejecución se agrupan y el canal se reconecta al perder conexión.
- Historial mediante `audits`, adaptado a la lista de campañas y sus campos `summary`, `sourceNodes`, `totalCases` y `totalExecutions`. Fechas, nodo, evaluación y paginación se aplican en Android a la lista recibida, porque el endpoint actual no acepta los parámetros anteriores. Las fechas filtran la creación de la campaña.
- Detalle mediante `audits/{auditId}`, con última ejecución, métricas y hallazgos; evidencia completa mediante `audits/{auditId}/evidence`.

## Registro de infraestructura

En sesión real, **Topología → Nueva infraestructura → Registrar en servidor** consulta los segmentos existentes y reutiliza el que tenga el mismo nombre, sin distinguir mayúsculas. Si no existe, crea uno mediante `POST topology/segments`, calculando el CIDR desde IP y máscara. Luego crea el equipo mediante `POST topology/assets` y su relación `PERTENECE_A` mediante `POST topology/edges`. La relación representa pertenencia al segmento; no implica conectividad física descubierta.

Los IDs son estables por infraestructura y alias para evitar duplicados al reintentar. Se respetan las validaciones de contención de red del backend. Si falla el alta del equipo después de crear el segmento, el segmento permanece disponible para el siguiente intento. Si el activo se registra pero falla su relación, la app lo informa sin repetir el alta del activo.

El backend actual no tiene `/register/infra` ni columnas para almacenar todo el JSON original. Se persisten nombre, tipo, IP, segmento y relación. `host`, `gateway`, propiedades adicionales e `idAccion` permanecen en el payload exportable mediante **Copiar payload JSON**; no se presentan como configuración remota guardada. En demostración se conserva el borrador completo en el dispositivo. La app no configura la red física de los equipos.

## Verificación

```powershell
.\gradlew.bat assembleDebug assembleDebugAndroidTest testDebugUnitTest lintDebug --console=plain
.\gradlew.bat connectedDebugAndroidTest --console=plain
```

Para la integración real con API, PostgreSQL, EMQX y simulador iniciados:

```powershell
.\gradlew.bat connectedDebugAndroidTest `
  '-Pandroid.testInstrumentationRunnerArguments.class=com.example.frontend.BackendFlowTest' `
  '-Pandroid.testInstrumentationRunnerArguments.runBackendTests=true' --console=plain
```

`BackendFlowTest` se omite por defecto sin `runBackendTests=true`. Crea un operador, segmento, activo, caso y ejecución QA en la base de desarrollo; no usa las credenciales del administrador. Para otro servidor de pruebas se puede pasar `-Pandroid.testInstrumentationRunnerArguments.backendUrl=http://DIRECCION:3000/api/v1/`.

Los resultados están en `verification/RESULTADOS.md`; los reportes completos se generan en `app/build/reports/`. El backend conserva sus pruebas unitarias (`npm test` dentro de `backend`).


## Actualización de frontend NG-Edge · 16/11/2026

La séptima pestaña **NG-Edge** incorpora inventario heterogéneo, formularios de pruebas, seguimiento, observaciones TCP/DNS/TLS y consulta PCAP. Funciona en demostración sin servidor; las operaciones nuevas esperan un contrato compatible. Consulta la [documentación completa](../../docs/ng-edge/README.md). El backend de esta carpeta corresponde a la entrega anterior y no se modificó en esta actualización.
