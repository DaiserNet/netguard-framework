# NG-Micro — firmware ESP32

Sonda de auditoría para ESP32, desarrollada en C con ESP-IDF 6.1 y FreeRTOS. Implementa conexión Wi-Fi, registro HTTP, heartbeat y recepción de órdenes MQTT sobre TLS, con pruebas de conectividad y reconocimiento acotadas por configuración local.

El proyecto está en [netguard_micro/](netguard_micro/). Requiere ESP-IDF 6.1.x, sus herramientas y una placa ESP32 para flasheo y pruebas físicas.

## Configurar y compilar

Con el entorno ESP-IDF activado, desde `firmware/esp32/netguard_micro`:

```sh
idf.py set-target esp32
idf.py menuconfig
idf.py build
idf.py -p /dev/ttyUSB0 flash monitor
```

Adapta el puerto a tu sistema. En **NetGuard Configuration**, configura Wi-Fi, identidad, segmento, URL de registro, broker MQTT, credenciales, destino y puertos autorizados. El backend utiliza CA y certificado/clave de cliente: aprovisiona `secrets/ca.pem`, `secrets/node.crt` y `secrets/node.key` antes de compilar. Consulta [Kconfig.projbuild](netguard_micro/main/Kconfig.projbuild), [CMakeLists.txt](netguard_micro/main/CMakeLists.txt) y [ng_config.c](netguard_micro/main/ng_config.c) para los requisitos de arranque. `sdkconfig.defaults` contiene valores compartidos; `sdkconfig`, claves y material local no se versionan.

El perfil normal utiliza el backend del proyecto. `NG_LAB_TOPICS` selecciona topics del laboratorio Lite; validar ese perfil no acredita por sí solo una integración completa con el backend.

## Verificación

Después de compilar, desde la misma carpeta y con un compilador C disponible en el equipo:

```sh
python3 tests/run_host.py
python3 tests/check_secrets.py
```

Las herramientas de [tools/](netguard_micro/tools/) incluyen comprobaciones de contratos, registro y pruebas físicas. Revisa sus argumentos y prepara los servicios/certificados de laboratorio antes de utilizarlas. Consulta también los [contratos compartidos](../../contracts/README.md); las capacidades ofrecidas por cada sonda deben corresponder a su implementación y configuración.
