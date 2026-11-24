# NetGuard Framework

[![GitHub Actions](https://img.shields.io/badge/CI-GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](https://github.com/DaiserNet/netguard-framework/actions/workflows/ci.yml)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-22-DD0031?logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white)
![EMQX](https://img.shields.io/badge/EMQX-6.3-00B173?logo=mqtt&logoColor=white)
![Nginx](https://img.shields.io/badge/NGINX-009639?logo=nginx&logoColor=white)
![Go](https://img.shields.io/badge/Go-1.27.4-00ADD8?logo=go&logoColor=white)
![ESP-IDF](https://img.shields.io/badge/ESP--IDF-6.1-E7352C?logo=espressif&logoColor=white)
![Android](https://img.shields.io/badge/Android-Java-3DDC84?logo=android&logoColor=white)

NetGuard es una plataforma de auditoría de redes de laboratorio. Permite registrar activos y sondas, ejecutar pruebas autorizadas de conectividad y seguridad, consultar resultados y almacenar evidencias PCAP.

El backend coordina las auditorías; los clientes web y Android permiten operarlas. Las sondas **NG-Micro** (ESP32) y **NG-Edge** (Orange Pi/Linux ARM64) ejecutan las pruebas según sus capacidades y reportan por MQTT sobre TLS.

## Tecnologías

| Componente | Tecnologías principales |
| --- | --- |
| Backend | Node.js, NestJS 11, TypeScript, Prisma 7, PostgreSQL 18, JWT y WebSocket |
| Web | Angular 22, TypeScript, RxJS, Cytoscape.js y SCSS |
| Android | Java, AndroidX, Material Components, Retrofit, OkHttp y Gradle |
| NG-Edge | Go, Eclipse Paho MQTT, tcpdump/libpcap y systemd |
| NG-Micro | C, ESP-IDF 6.1 y FreeRTOS sobre ESP32 |
| Comunicación | HTTP/HTTPS, WebSocket, MQTT 5 sobre TLS con EMQX y contratos JSON Schema |
| Pruebas e integración | Jest, Vitest, Go test, pruebas Android, Docker Compose y GitHub Actions |

## Estructura y documentación

| Directorio | Contenido y guía |
| --- | --- |
| [backend/](backend/README.md) | API, autenticación, persistencia, coordinación de pruebas y despliegue |
| [frontend/](frontend/README.md) | Cliente web, topología, auditorías y descarga de evidencias |
| [frontend/Android-Final/](frontend/Android-Final/README.md) | Aplicación Android y conexión al servidor |
| [firmware/edge/](firmware/edge/README.md) | Agente Linux, inventario autorizado, captura y entrega de PCAP |
| [firmware/esp32/](firmware/esp32/README.md) | Firmware NG-Micro, configuración y compilación |
| [contracts/](contracts/README.md) | Esquemas de mensajes y ejemplos para validar la comunicación |
| [scripts/](scripts/) | Preparación del entorno, validaciones y herramientas de CI |

## Full Lab: arquitectura ideal de ejecución

El **Full Lab** reúne el servidor NetGuard en Docker, las sondas y los destinos auditables en una red de laboratorio segmentada. El servidor ejecuta cuatro servicios: **frontend Angular servido por Nginx, backend NestJS, PostgreSQL y EMQX**. Las sondas NG-Micro y NG-Edge operan en sus dispositivos y generan el tráfico de prueba desde su segmento.

```mermaid
flowchart LR
    CLIENTS["Operador: web / Android"] -->|HTTPS / WSS| TLS["Proxy TLS del laboratorio"]
    subgraph SERVER["Gestión: servidor Docker"]
        WEB["Frontend Angular / Nginx"]
        API["Backend NestJS"]
        DB[("PostgreSQL")]
        MQTT["EMQX / MQTT 5 sobre TLS"]
        PCAP[("Volumen PCAP")]
        WEB -->|REST / WebSocket| API
        API --> DB
        API --> PCAP
        API <-->|Órdenes / resultados| MQTT
    end
    TLS -->|Web| WEB
    TLS -->|API / WebSocket| API
    subgraph PROBES["Segmento de sondas"]
        EDGE["NG-Edge / Orange Pi"]
        MICRO["NG-Micro / ESP32"]
    end
    EDGE <-->|MQTT TLS / 8883| MQTT
    MICRO <-->|MQTT TLS / 8883| MQTT
    EDGE -->|Registro / entrega PCAP HTTPS| TLS
    MICRO -->|Registro HTTP o HTTPS| API
    EDGE -->|Tráfico de auditoría| FW["OPNsense / reglas entre segmentos"]
    MICRO -->|Tráfico de auditoría| FW
    FW --> TARGETS["DMZ de pruebas: TCP, DNS y TLS"]
```

| Parte del laboratorio | Preparación |
| --- | --- |
| Gestión | Servidor Docker con backend, web, PostgreSQL, EMQX y volúmenes persistentes |
| Red | OPNsense y segmentos/VLAN de gestión, sondas y destinos, con rutas y reglas para las pruebas |
| Destinos | Servicios TCP, DNS y TLS con direcciones y puertos registrados en la topología |
| Sondas | Identidad, certificados, interfaz, segmento y capacidades; NG-Edge también requiere su inventario local autorizado |
| Acceso y evidencias | Proxy HTTPS/WSS, CA confiable y JWT para la entrega PCAP de NG-Edge |

Los Compose actuales preparan los servicios del servidor. La red segmentada, OPNsense, el proxy TLS, los destinos y las sondas se aprovisionan como parte del Full Lab. Las IP, nombres de certificados, activos registrados y políticas de las sondas deben corresponder al laboratorio real.

## Arranque del servidor con Docker

Requiere **Docker con Compose** activo. Para preparar certificados y credenciales con los scripts del repositorio se utilizan **Node.js 24 y npm 11.19**, las versiones usadas en CI. Ejecuta los comandos desde la raíz.

### 1. Preparar la configuración

Sigue la [preparación del despliegue](backend/README.md#despliegue-del-backend-con-docker-compose) para crear `backend/.env.deploy`, generar el material TLS/MQTT y configurar las credenciales de base, broker, JWT y operador inicial. `NETGUARD_DEPLOY_DATABASE_URL` debe utilizar `postgres:5432`, que es el destino dentro de Docker.

El [Compose base](backend/compose.yaml) define PostgreSQL y EMQX; el [Compose de despliegue](backend/compose.deploy.yaml) incorpora el backend, migraciones y operador inicial. El frontend se construye con su [Dockerfile](frontend/Dockerfile) y se conecta a la misma red Docker.

### 2. Levantar backend, PostgreSQL y EMQX

```sh
docker compose --project-name netguard-full-lab --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml config --quiet
docker compose --project-name netguard-full-lab --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml up --build --wait --wait-timeout 300 backend
```

Compose aplica las migraciones, crea el operador si la base está vacía y espera a que el backend confirme PostgreSQL y MQTT disponibles. PostgreSQL, EMQX y las evidencias PCAP utilizan volúmenes persistentes.

### 3. Levantar el frontend en la misma red

```sh
docker build --tag netguard-frontend:full-lab frontend
docker run --detach --name netguard-full-lab-frontend --network netguard-full-lab_default --publish 127.0.0.1:8080:8080 netguard-frontend:full-lab
```

La web queda en `http://127.0.0.1:8080`. Nginx reenvía `/api/v1` y `/ws` a `backend:3000` mediante la red `netguard-full-lab_default`. Inicia sesión con el operador configurado en `backend/.env.deploy`.

Comprueba los servicios y la comunicación desde la web:

```sh
docker compose --project-name netguard-full-lab --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml ps
curl --fail http://127.0.0.1:8080/api/v1/health
```

### 4. Conectar el Full Lab

El acceso anterior utiliza loopback en el servidor. Para acceder desde Android y las sondas, prepara el proxy del laboratorio con HTTPS/WSS: sirve la web desde el puerto local 8080 y dirige `/api/v1` y `/ws` al backend local en el puerto 3000. La ruta de carga PCAP debe admitir un cuerpo multipart superior a 5 MiB, por ejemplo 6 MiB. NG-Edge exige HTTPS y comprueba CA, hostname, JWT y recibo de la evidencia.

Configura `LAB_BIND_ADDRESS` en `backend/.env.deploy` con la IP de gestión accesible desde las sondas para publicar EMQX en `8883`; aplica el cambio con el comando Compose de arranque. Aprovisiona certificados que correspondan al nombre del broker y credenciales/ACL por sonda. El material generado inicialmente incluye las identidades del backend y del nodo de prueba; prepara las identidades de las sondas adicionales.

Prepara los segmentos y reglas OPNsense, levanta los servicios auditables, registra sus activos y configura las sondas con las guías [NG-Micro](firmware/esp32/README.md) y [NG-Edge](firmware/edge/README.md). Los destinos y permisos del inventario local de NG-Edge deben coincidir con las pruebas seleccionadas. La app Android utiliza la URL del servidor accesible desde su red.

### Apagar el servidor del laboratorio

```sh
docker rm --force netguard-full-lab-frontend
docker compose --project-name netguard-full-lab --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml down
```

Estos comandos conservan los volúmenes de datos. Detén también las sondas y los entornos externos que hayas iniciado para el Full Lab.

## Verificación

Para las comprobaciones de desarrollo con Node.js, instala primero las dependencias:

```sh
npm ci --prefix backend
npm ci --prefix frontend
```

```sh
npm run test:contracts  # Contratos y fixtures JSON
npm test                # Contratos, backend y web
npm run lint            # Backend y web
npm run build           # Backend y web
```

Las pruebas de firmware, Android y las integraciones con infraestructura real tienen sus propios requisitos y comandos en cada guía. Las capacidades anunciadas por una sonda y su inventario local determinan qué pruebas puede ejecutar; el catálogo del servidor puede ser más amplio.

Versiona código, ejemplos sin secretos y archivos de bloqueo de dependencias. Las dependencias instaladas, resultados de compilación, credenciales y preferencias locales de editores se excluyen mediante `.gitignore`.
