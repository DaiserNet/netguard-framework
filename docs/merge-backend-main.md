# Integración backend → main (03/11/2026)

Integración local en `codex/merge-backend-main`. Base: `origin/main` (`bdc5391`); rama entrante: `origin/backend` (`f00980b`). Se actualizaron las referencias con `git fetch origin --prune`. No se publicó ninguna rama ni se abrió un PR. Las ramas locales `main` y `backend` conservan sus puntas originales.

## Conflictos detectados y resolución

| Archivo | Causa | Resolución aplicada |
| --- | --- | --- |
| `backend/package.json` | backend incorpora dependencias y scripts; main añade overrides de seguridad | Conservar las dependencias nuevas y los overrides de main. El postinstall solo genera Prisma; preparar MQTT explícitamente con `npm run mqtt:setup`. |
| `backend/package-lock.json` | Cambian simultáneamente el árbol de dependencias y los overrides | Regenerar mediante npm, sin combinar manualmente bloques del lockfile. Aplicar actualización compatible de body-parser y comprobar `npm ci`. |
| `backend/scripts/verify-mqtt.cjs` | backend simplifica la prueba mientras main incorpora comprobaciones de TLS y ACL | Conservar la prueba estricta de main: un timeout no prueba un rechazo. Conservar también sus auxiliares de certificados y bootstrap. |

No se usó una selección global de «ours» o «theirs»: habría perdido funcionalidad de backend o correcciones del CI.

## Incompatibilidades que Git no detectaba

- Restaurar `backend/eslint.config.mjs`, que backend eliminaba, y corregir tipado, imports y mocks sin desactivar reglas ni aserciones de pruebas.
- Conservar `backend/tsconfig.build.json` de main: sin rootDir e include explícitos la compilación produce `dist/src/main.js`; start:prod, Docker y los scripts esperan `dist/main.js`.
- Evitar ejecutar setup MQTT en postinstall: el Dockerfile instala dependencias antes de copiar scripts; además instalar dependencias no debe preparar un laboratorio local. Integración ya ejecuta setup explícitamente.
- Conservar Compose y configuración EMQX de main: versiones coherentes con smoke, volúmenes aislados por proyecto, sin nombres globales y con separación de client IDs por certificado. Mantener la ACL entrante, incluido el tópico register.
- Los diez scripts de integración eliminados por backend ya no sirven para la arquitectura nueva. La lista explícita ahora ejecuta persistencia PostgreSQL, MQTT estricto y `verify-api.cjs`; se mantiene el bloqueo ante cambios inesperados del inventario y la propagación de fallos. La nueva prueba levanta el backend compilado en el puerto 13000 sobre la infraestructura temporal, comprueba salud real, login bcrypt/JWT, accesos REST protegidos y WebSocket ping/pong.
- Adaptar smoke a `services.database`, hashes bcrypt, `access_token`, duración JWT en texto, lista de auditorías como arreglo y ping/pong del gateway nuevo. El smoke anterior esperaba un protocolo de suscripciones que este gateway ya no implementa.
- Mantener protegida la lectura de nodos con JwtAuthGuard e importar AuthModule. La ruta de registro conserva el comportamiento de la rama entrante.
- Adaptar el login del frontend al contrato nuevo, manteniendo soporte para el anterior; añadir una prueba de esa conversión.
- Limitar Vitest a dos workers para evitar agotar recursos al iniciar procesos de pruebas.

## Migraciones y bases existentes

Backend eliminaba las migraciones anteriores y añadía un nuevo init que recreaba tablas ya existentes. Se restauró todo el historial de main y se sustituyó el init entrante por una migración incremental que únicamente añade `TLS_AUDIT` al enum `TestVector`.

Se conservan AuditLog, el valor histórico HID y las columnas event_id/event_digest. Las dos columnas quedan ignoradas por el cliente nuevo; no se borra información para acomodar el código nuevo. `prisma migrate diff` entre el esquema de main y el integrado confirma que el único cambio SQL necesario es añadir TLS_AUDIT. Esto compara esquemas; no sustituye una ejecución real de migrate deploy.

Si una base ya aplicó el init original de backend, esta rama cambia el contenido de una migración aplicada: hay que reconciliar esa base por separado antes de desplegar. No ejecutar reset ni borrar volúmenes con datos. La ruta incremental preparada está dirigida a bases que siguen el historial de main y a bases nuevas.

## Evidencia local

| Validación | Resultado |
| --- | --- |
| Instalación limpia backend con npm ci y postinstall | Correcta |
| Prisma generate y validate | Correctas |
| ESLint backend | Correcto, sin reglas desactivadas |
| Pruebas backend | 12 suites, 95 pruebas aprobadas |
| Compilación backend | Correcta, comprobados dist/main.js y cliente Prisma compilado |
| Inicialización Nest con WsAdapter | Correcta con MQTT deshabilitado, sin consultas a PostgreSQL |
| ESLint frontend | Correcto |
| Pruebas frontend | 44 archivos, 197 pruebas aprobadas |
| Compilación frontend production | Correcta |
| npm audit --audit-level=high | Ambos lockfiles sin vulnerabilidades altas ni críticas |
| Hallazgos restantes npm audit | Backend: 3 bajos y 29 moderados; frontend: 18 moderados |
| Sintaxis JavaScript y YAML de workflows/Compose | Correcta |
| Sintaxis Bash del runner de integración modificado | Correcta |
| Integración real, build Docker y smoke de contenedores | Pendientes: motor Docker local apagado y jobs diseñados para runner Linux |

Los logs locales están en `reports/merge/`, ignorados por Git. En Windows fue necesario ejecutar Vitest fuera del sandbox porque el sandbox bloqueaba el renombrado de archivos temporales.

La nueva integración no reproduce toda la cobertura de los doce scripts anteriores: queda pendiente ampliar pruebas reales de topología, despacho de ejecuciones y recepción de telemetría para la arquitectura nueva. Las pruebas unitarias no equivalen a esa cobertura. Tampoco se ha validado todo el flujo funcional de la UI ni la compatibilidad completa de los eventos del frontend con el gateway nuevo.

## Publicar y verificar el PR

```powershell
git switch codex/merge-backend-main
git status
git push -u origin codex/merge-backend-main
```

Crear el PR con base `main` y compare `codex/merge-backend-main`. Esta rama contiene ambos historiales y las correcciones; un PR directamente desde la punta original de backend no contiene estas resoluciones. Si el equipo exige usar backend como origen, primero incorporar esta rama en backend y publicar esa actualización coordinadamente.

El workflow se activa en pull_request a main y push a main; publicar solo esta rama no dispara el CI de PR hasta abrir el PR. También se puede ejecutar workflow_dispatch seleccionando la rama publicada. Mantener todos los gates: calidad backend/frontend, auditorías, integración y contenedores. El último job depende de los anteriores y puede aparecer omitido si fallan.

El runner debe estar conectado y libre con etiquetas `self-hosted`, `linux`, `x64`, `netguard-ci`; necesita Docker Linux accesible por su usuario, Compose, OpenSSL, setfacl, ss, timeout, Git y acceso a registros de dependencias e imágenes. No se verificó su estado remoto en esta sesión.

Si un job queda queued, revisar disponibilidad y etiquetas del runner. Si falla instalación, revisar red y sincronización package.json/lockfile. Si falla integración, revisar el CSV del artefacto y logs de EMQX; no convertir timeouts en éxitos. Si puertos o recursos temporales están ocupados, revisar el proyecto indicado antes de limpiar; no borrar indiscriminadamente volúmenes del laboratorio.

No se puede asegurar un CI verde hasta ejecutar los jobs completos en el runner Linux. Integrar en main solamente después de revisar el diff y aprobar todos los checks requeridos del PR.
