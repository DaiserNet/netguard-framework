# NetGuard Framework

## Arranque local del backend con Docker Compose

### Preparación inicial

Crea `backend/.env.deploy` con estas variables.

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

- Genera valores aleatorios para `POSTGRES_PASSWORD`, `EMQX_NODE_COOKIE` y `NETGUARD_DEPLOY_JWT_SECRET`. El secreto JWT requiere al menos 32 caracteres.
- En `NETGUARD_DEPLOY_DATABASE_URL` usa el host `postgres`, el puerto `5432` y el mismo usuario, contraseña y base definidos para PostgreSQL. Codifica la contraseña para URI si contiene caracteres reservados.
- `NETGUARD_DEPLOY_MQTT_DIR` apunta al directorio que contiene `certs/` e `infra/emqx/local/auth-bootstrap.json`. El valor `.` usa `backend/`. Para preparar ese material en un laboratorio, ejecuta `npm ci --prefix backend` y `npm --prefix backend run mqtt:setup` desde la raíz. Ese último comando también prepara TLS. Usa en `NETGUARD_DEPLOY_MQTT_PASSWORD` la contraseña de la identidad `netguard-api` del mismo entorno.
- En el primer arranque de una base vacía, proporciona `NETGUARD_DEPLOY_OPERATOR_PASSWORD`. El sembrado omite la creación si la base ya contiene usuarios.

### Arranque

Desde la raíz del repositorio, comprueba la configuración después de prepararla o cambiarla:

```powershell
docker compose --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml config --quiet
```

Con la configuración válida, construye y arranca el backend con un solo comando:

```powershell
docker compose --env-file backend/.env.deploy -f backend/compose.yaml -f backend/compose.deploy.yaml up --build --wait --wait-timeout 300 backend
```

Compose espera a PostgreSQL, aplica las migraciones, siembra el operador inicial y espera a que el backend esté saludable con PostgreSQL y MQTT. La API responde en `http://127.0.0.1:3000/api/v1/health` con el puerto predeterminado.