# Verificación de entrega · 1 de noviembre de 2026

- Proyecto: FrontEnd, aplicación com.example.frontend, etiqueta NetGuard-ESP.
- assembleDebug: BUILD SUCCESSFUL.
- assembleDebugAndroidTest: BUILD SUCCESSFUL.
- testDebugUnitTest: 13 pruebas, 0 fallos y 0 errores.
- lintDebug: BUILD SUCCESSFUL, 0 errores; conserva advertencias de estilo, accesibilidad y textos en los layouts (ver informe completo del proyecto).
- Instalación del APK: Success.
- Emulador disponible: Medium_Phone, Android API 37; resolución de comprobación 540 × 1200.
- Instrumentación AndroidJUnitRunner: OK (2 tests), última ejecución 26.149 segundos.
- Flujos ejercitados: seis pantallas; validación de acceso; entrada explícita a demostración; JSON inválido; campos restaurados tras recreación; guardado local; rechazo de alias duplicado; Servidor y Host; copia a portapapeles; agrupación de infraestructura; persistencia; búsqueda de nodos; filtros de resultados; detalle de nodo; detalle de auditoría.
- Capturas revisadas visualmente. En el primer arranque apareció un aviso ANR de System UI del emulador, que se cerró antes de repetir la verificación final. El registro final de AndroidRuntime no contiene excepciones fatales de com.example.frontend.
- Tras cerrar el proceso se arrancó otra vez mediante LoginActivity, que recuperó la sesión y abrió MainActivity con Status: ok.

Alcance: front Android. No se comprobó ni se implementó el registro remoto de infraestructura, persistencia en base de datos de servidor ni comunicación con dispositivos ESP32 reales. Se entregan borradores locales y payload exportable; la integración de /register/infra queda pendiente del equipo.
