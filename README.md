# NetGuard-ESP.API

NestJS 11 / TypeScript / Prisma 7 / PostgreSQL / MQTT 5 con mTLS.
HU-002 prepara los servicios centrales y su disponibilidad. HU-003 agrega registro
persistente de nodos ESP32. HU-004 completa MQTT/TLS, autenticación local y ACL por nodo. No se implementan flujos
de auditoría, estados operativos, telemetría de negocio ni eventos WebSocket.

Requisitos: Node.js 24, Docker con motor Linux y Compose v2 o posterior, OpenSSL.
Se conserva el despliegue inicial: backend en Node.js y únicamente PostgreSQL/EMQX
en Compose. No se agrega un dashboard ni otros servicios.

## Inicio local reproducible

Desde la raíz del proyecto, en PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
npm run mqtt:setup
docker compose config --quiet
npm run infra:up
npm run prisma:migrate:deploy
npm run build
npm run start:prod
```

Configurar `.env` antes del arranque: `DATABASE_URL` debe coincidir con
`POSTGRES_*`; `EMQX_NODE_COOKIE` es obligatorio. Configurar secretos únicamente en `.env`; `.env.example` no contiene contraseñas. Para HU-002 completa, usar `MQTT_ENABLED=true` y
certificados válidos. El archivo `.env` existente no se reemplaza con el ejemplo.
Para desarrollo incremental puede usarse `npm run start:dev`.

`prisma:migrate:deploy` aplica la migración versionada sin resetear la base.
La salud verifica conectividad; no sustituye aplicar/verificar migraciones.

## Disponibilidad

- `GET /api/v1/health`: verifica PostgreSQL con Prisma (`SELECT 1`) y consulta
  el estado del cliente MQTT ya existente. HTTP 200 cuando PostgreSQL está disponible
  y MQTT está conectado o deshabilitado; HTTP 503 si falla una dependencia habilitada.
- `GET /api/v1/health/live`: conserva HTTP 200 mientras el proceso responde,
  aunque PostgreSQL o EMQX estén caídos.
- Ambos endpoints envían `Cache-Control: no-store`. No exponen secretos ni errores internos.

```json
{
  "status": "ok",
  "services": {
    "backend": "up",
    "postgres": "up",
    "mqtt": "up"
  }
}
```

`mqtt: "disabled"` significa omisión explícita por configuración, nunca conexión
confirmada. Un 200 con MQTT deshabilitado sirve al desarrollo aislado, pero no
demuestra que los tres servicios exigidos por HU-002 estén disponibles.
Durante la conexión/reconexión MQTT puede aparecer `down` temporalmente.
Se observa la conexión MQTT 5/TLS. HU-004 ofrece puertos de publicación/suscripción; al arrancar no se usan topics de negocio.
El estado MQTT no verifica permisos de publicación ni procesamiento de telemetría.

`DATABASE_TIMEOUT_MS` (5000 por defecto, rango 1–60000) limita adquisición/conexión
del pool y consulta. En el peor caso pueden sumarse ambas esperas.
La conexión perezosa permite iniciar el backend antes que la infraestructura;
cada consulta de salud vuelve a comprobar PostgreSQL y permite detectar recuperación.

## Acceso desde la red del laboratorio

Por defecto se mantiene el acceso local. Para el servidor del laboratorio:

1. En `.env`, establecer `HOST` y `LAB_BIND_ADDRESS` a su IP privada real.
   `HOST` controla Node.js; `LAB_BIND_ADDRESS` publica PostgreSQL y EMQX en esa interfaz.
2. Ajustar `DATABASE_URL` a esa IP y `POSTGRES_PORT`. Ajustar `MQTT_URL` a un
   nombre DNS/IP del certificado del broker y `MQTT_PORT`. Los valores de ejemplo
   usan localhost y deben actualizarse si se publica únicamente la interfaz privada.
3. Hacer que ese nombre resuelva hacia la IP privada desde los equipos del laboratorio.
   El certificado de desarrollo incluye DNS `emqx`; se puede resolver ese nombre
   en DNS/hosts locales. Para otro nombre o IP, provisionar un certificado con su SAN.
   Mantener la CA y un certificado de cliente firmado; nunca desactivar la verificación TLS.
4. Permitir los puertos configurados (3000, 5432 y 8883 por defecto) solamente desde
   la red del laboratorio en el firewall del servidor. Ajustar `CORS_ORIGINS` al origen
   del dashboard cuando exista.
5. Reaplicar `npm run infra:up`, reiniciar el backend y comprobar desde otro equipo:
   `GET http://IP_PRIVADA:3000/api/v1/health`, conexión PostgreSQL autenticada y
   conexión MQTT con TLS/certificado. Deben aparecer los tres servicios en `up`.

## Persistencia y pruebas

`postgres_data` se monta en `/var/lib/postgresql`, conservando la configuración
existente para PostgreSQL 18. `docker compose restart` y `npm run infra:down`
conservan los volúmenes. No usar `docker compose down -v` ni eliminar el volumen
si se desea conservar información.

```powershell
npm run prisma:validate
npm run lint
npm test
npm run build
npm run verify:persistence
```

Las unitarias usan mocks de los puertos; no requieren Docker ni conexiones reales.
`verify:persistence` es una verificación de integración **opcional y explícita**:
requiere Docker y la migración aplicada, crea una marca técnica en un esquema aislado,
reinicia y luego recrea únicamente el contenedor PostgreSQL, y comprueba el dato
mediante Prisma después de cada operación. Limpia su tabla/esquema al terminar,
sin insertar registros en `logs_auditoria`. Interrumpe brevemente la BD local;
no se ejecuta con `npm test` ni en CI. Si la BD impide la limpieza, informa el
nombre exacto del esquema técnico pendiente.

El procedimiento detallado y el plan de pruebas están en [docs/HU-002.md](docs/HU-002.md).

## Diseño y base conservada

Monolito modular hexagonal: adaptadores → aplicación/puertos.
`HealthModule` compone el caso de uso puro `CheckHealthUseCase`, su puerto de
PostgreSQL y su puerto de estado MQTT. El controller solo traduce el resultado a HTTP.
Prisma y MQTT permanecen dentro de infraestructura; no hace falta agregar entidades
de dominio o estrategias para esta HU.

`AuditLog` se sigue mapeando a `logs_auditoria`: UUIDv7, JSONB, TIMESTAMPTZ(6),
índices y restricción UUIDv7 conservados, sin nuevas migraciones ni campos.
Se conserva el scaffold preexistente de auditorías/Strategy y WebSocket en disco,
pero no se registra en el arranque de HU-002. No hay endpoint WebSocket activo.

Certificados excluidos de Git: CA de 365 días y servidor/API de 90 días.
EMQX exige mTLS y contraseña local; ACL para CN `netguard-api` y el node_id de cada cliente provisionado.
En Linux, dar al usuario del contenedor permiso de lectura de `server.key`.
Conservar `emqx@emqx.netguard.local` al reutilizar el volumen del broker.

- Cliente Prisma: `npm run prisma:generate`.
- Cambios de BD futuros: `npm run prisma:migrate:dev -- --name descripcion`.
- CI conserva instalación, validación Prisma, lint, Jest y build.
- Semgrep/Trivy: workflow manual preexistente.
- Revisar los overrides de Prisma cuando se corrijan sus dependencias en origen.

## Registro de nodos — HU-003

POST /api/v1/nodes/register registra node_id, firmware_version, ip y logical_segment.
El mismo node_id actualiza metadatos y fecha de registro sin duplicar la fila;
se conserva created_at. No se calcula disponibilidad ni se recibe heartbeat.
Contrato, decisiones y pruebas: [docs/HU-003.md](docs/HU-003.md).
Verificación opcional con PostgreSQL y HTTP: npm run verify:nodes (tras migración y build).

## Comunicación segura — HU-004

Preparación local: `npm run mqtt:setup`. Verificación con broker: `npm run verify:mqtt`.
Puertos, autenticación, ACL, certificados y alcance: [docs/HU-004.md](docs/HU-004.md).
