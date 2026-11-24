# Backend de NetGuard

API NestJS para operadores, topología, inventario de sondas, despacho de auditorías, evaluación y almacenamiento de evidencias. Utiliza Prisma/PostgreSQL, MQTT sobre TLS con EMQX, autenticación JWT y eventos WebSocket.

## Desarrollo local

Desde la raíz del repositorio, con Node.js 24, npm 11.19 y Docker Compose:

```sh
npm ci --prefix backend
npm run setup
npm run start:backend
```

`setup` usa [`.env.example`](.env.example) para preparar `backend/.env`, las credenciales, certificados, infraestructura, Prisma y datos iniciales. Necesita Docker activo. Comprueba su salida porque las migraciones y el sembrado pueden emitir avisos sin detener todo el script. Si se cambian las credenciales PostgreSQL, `DATABASE_URL` debe mantenerse sincronizada.

La API utiliza `/api/v1` y el puerto 3000; `GET /api/v1/health` informa del estado de la base y MQTT. Los eventos se publican en `/ws`. El usuario inicial se configura con `OPERATOR_USERNAME` y `OPERATOR_PASSWORD` en el archivo local.

Comandos de mantenimiento desde la raíz:

```sh
npm --prefix backend run mqtt:setup
npm run infra:up
npm --prefix backend run prisma:generate
npm --prefix backend run prisma:migrate:deploy
npm run seed
```

`mqtt:setup` prepara material TLS y autenticación local; ejecútalo antes de arrancar el broker por primera vez. Los certificados, claves y archivos `.env` son locales y no se versionan.

## Despliegue del backend con Docker Compose

Crea `backend/.env.deploy` con estas variables y completa sus valores privados:

```dotenv
POSTGRES_USER=netguard
POSTGRES_DB=netguard
POSTGRES_PASSWORD=
EMQX_NODE_COOKIE=
NETGUARD_DEPLOY_DATABASE_URL=
NETGUARD_DEPLOY_JWT_SECRET=
NETGUARD_DEPLOY_MQTT_DIR=.
NETGUARD_DEPLOY_MQTT_PASSWORD=
NETGUARD_DEPLOY_OPERATOR_USERNAME=admin
NETGUARD_DEPLOY_OPERATOR_PASSWORD=
```

- Genera valores aleatorios para la contraseña PostgreSQL, la cookie EMQX y el secreto JWT; este último requiere al menos 32 caracteres.
- `NETGUARD_DEPLOY_DATABASE_URL` debe usar el host `postgres`, puerto `5432` y las mismas credenciales/base de PostgreSQL. Codifica la contraseña para URI si contiene caracteres reservados.
- `NETGUARD_DEPLOY_MQTT_DIR` apunta al directorio con `certs/` e `infra/emqx/local/auth-bootstrap.json`; `.` usa `backend/`. Para prepararlo en laboratorio, instala las dependencias del backend y ejecuta `npm --prefix backend run mqtt:setup` desde la raíz. Usa la contraseña de la identidad `netguard-api` en `NETGUARD_DEPLOY_MQTT_PASSWORD`.
- En una base vacía, proporciona la contraseña del operador inicial. El sembrado omite su creación si ya existen usuarios.

Valida y arranca desde la raíz del repositorio:

```sh
docker compose --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml config --quiet
docker compose --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml up --build --wait --wait-timeout 300 backend
```

Compose espera a PostgreSQL, aplica migraciones, siembra el operador y espera un backend saludable con base y MQTT disponibles. La API se expone por defecto en `http://127.0.0.1:3000/api/v1/health`. La entrega PCAP desde NG-Edge requiere un terminador HTTPS con certificado válido delante del servicio HTTP.

Para detener este despliegue, conservando los volúmenes:

```sh
docker compose --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml down
```

## Verificación

```sh
npm --prefix backend run prisma:validate
npm run test:backend
npm run test:e2e
npm run test:contracts
npm run lint:backend
npm run build:backend
```

Consulta los [contratos de comunicación](../contracts/README.md) y los scripts de [pruebas e integración](scripts/) para los escenarios que necesitan base, broker o sondas reales.
