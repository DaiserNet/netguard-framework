# Diagnóstico y ajuste del escaneo de la imagen web

Fecha: 20 de noviembre de 2026.

## Qué indica el fallo

La ejecución compartida termina con `frontend: scanner=1, informe=0`. El JSON se generó y pasó la comprobación de formato/identidad de imagen, pero Trivy devolvió un código de rechazo. La política de CI utiliza `vuln,secret`, severidades HIGH/CRITICAL y `--exit-code 1`.

El log compartido no incluye el contenido de `frontend.json`, así que no permite identificar un paquete o CVE concreto. No se atribuye el fallo a una vulnerabilidad específica sin ese informe. El artifact de GitHub Actions `trivy-images-<run_id>-<run_attempt>` conserva los JSON completos.

La reconstrucción local del código original ya pasó con Trivy 0.76.1 y la configuración de CI. Esto apunta a paquetes antiguos en una capa reutilizada por el runner persistente, pero es una inferencia: la imagen fallida no estaba disponible localmente.

## Cambios

- `Dockerfile`: se actualizan todos los paquetes instalados del runtime con `apk upgrade --no-cache`, además de conservar los mínimos existentes de Nginx, libexpat y libxslt. La eliminación de módulos no utilizados deja de ocultar errores mediante `|| true`.
- `.github/workflows/ci.yml`: el build del frontend utiliza `--no-cache-filter runtime`. Renueva esa etapa en cada ejecución y conserva la caché de compilación Angular. `apk --no-cache` por sí solo no invalida una capa Docker ya construida; Docker documenta la [invalidación de caché por etapa](https://docs.docker.com/build/cache/invalidation/).
- `scripts/summarize-trivy.cjs`: después de validar el informe se imprimen CVE, paquete, versión instalada/corregida y destino. Para secretos solo se muestran regla, archivo y línea; nunca el valor detectado ni el código circundante.
- `scripts/summarize-trivy.test.cjs`: tres pruebas del resumen, incluidos el filtrado de severidad y la omisión de valores secretos. Se ejecutan también en el job de calidad del frontend.

No se desactiva Trivy, no se introducen exclusiones y no se reducen las severidades. El rechazo original del scanner y la validación de identidad del informe siguen determinando el resultado del job. Backend, firmware y Android no necesitan cambios para este ajuste.

## Verificación realizada

1. Build de producción de la imagen Linux/amd64 con el mismo comando actualizado de CI.
2. Trivy 0.76.1, fijado al mismo digest que el workflow: resultado 0, sin vulnerabilidades ni secretos HIGH/CRITICAL en el informe de la imagen final.
3. Tres pruebas del resumen aprobadas; YAML del workflow y sintaxis Bash de las etapas modificadas validados.
4. `nginx -t` aprobado. Contenedor con usuario 101, sistema de archivos de solo lectura y `/tmp` temporal: se comprobaron SPA, rutas profundas, 404 de archivos inexistentes y proxy REST/WebSocket contra un servidor temporal de pruebas. Esto valida el transporte del proxy; no sustituye la integración completa con el backend real.

Los informes locales están en `frontend/tmp/trivy/frontend-before.json` y `frontend-after.json`; son artefactos locales ignorados por Git. La imagen final analizada quedó identificada como `sha256:3450d9777dae6d17a447c5f408e27ed889b37439bce9b1399ef36f196058d5cb` en este entorno. El ID cambiará en otra compilación; CI valida siempre el ID construido en su propia ejecución.

## Aplicarlo al PR

Hay que incluir estos archivos en un nuevo commit y subirlo a la rama del PR, o volver a ejecutar CI cuando el commit esté disponible. Una ejecución sobre el commit anterior no utiliza el arreglo nuevo. Si aparece otro hallazgo, el log mostrará el paquete/CVE o la regla de secreto, y el artifact conservará el detalle para investigarlo.
