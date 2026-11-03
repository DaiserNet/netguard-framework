#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ "${GITHUB_ACTIONS:-}" == "true" && "${RUNNER_OS:-}" == "Linux" ]] ||
  fail "Este script requiere GitHub Actions en Linux."

for tool in git tar realpath; do
  command -v "$tool" >/dev/null ||
    fail "Falta una herramienta requerida: $tool"
done

for variable in GITHUB_REPOSITORY_ID GITHUB_RUN_ID GITHUB_RUN_ATTEMPT; do
  [[ "${!variable:-}" =~ ^[0-9]+$ ]] ||
    fail "Identificador de ejecución inválido: $variable"
done

for variable in GITHUB_WORKSPACE RUNNER_TEMP GITHUB_ENV GITHUB_SHA; do
  value="${!variable:-}"
  [[ -n "$value" && "$value" != *$'\n'* && "$value" != *$'\r'* ]] ||
    fail "Variable de contexto inválida: $variable"
done

[[ "$GITHUB_SHA" =~ ^[0-9a-fA-F]{40}$ ]] ||
  fail "GITHUB_SHA no contiene un SHA válido."

[[ -f "$GITHUB_ENV" && -w "$GITHUB_ENV" ]] ||
  fail "El archivo GITHUB_ENV no está disponible para escritura."

workspace="$(realpath -e -- "$GITHUB_WORKSPACE")"
temp_root="$(realpath -e -- "$RUNNER_TEMP")"

[[ "$temp_root" != "$workspace" && "$temp_root" != "$workspace/"* ]] ||
  fail "RUNNER_TEMP debe estar fuera del checkout."

[[ "$(git -C "$workspace" rev-parse --show-toplevel)" == "$workspace" ]] ||
  fail "GITHUB_WORKSPACE debe ser la raíz del repositorio."

[[ "$(git -C "$workspace" rev-parse HEAD)" == "$GITHUB_SHA" ]] ||
  fail "El checkout no coincide con el SHA que se debe probar."

project="netguard-ci-it-${GITHUB_REPOSITORY_ID}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
context="$temp_root/$project"
backend="$context/backend"
reports="$workspace/reports/integration/$project"

# mkdir falla si el contexto ya existe; nunca reutilizamos otro entorno.
mkdir -- "$context"
printf '%s\n' "$project" > "$context/.netguard-ci-project"

# Registrar el contexto antes de continuar permite limpiarlo ante fallos.
[[ "$backend" != *:* && "$backend" != *,* ]] ||
  fail "La ruta temporal contiene separadores incompatibles con Compose."

{
  printf 'NETGUARD_INTEGRATION_DIR=%s\n' "$context"
  printf 'NETGUARD_BACKEND_DIR=%s\n' "$backend"
  printf 'NETGUARD_REPORT_DIR=%s\n' "$reports"
  printf 'COMPOSE_PROJECT_NAME=%s\n' "$project"
  printf 'COMPOSE_FILE=%s\n' "$backend/compose.yaml"
  printf 'COMPOSE_ENV_FILES=%s\n' "$backend/.env"
  printf 'COMPOSE_PATH_SEPARATOR=:\n'
  printf 'COMPOSE_PROFILES=\n'
  printf 'COMPOSE_DISABLE_ENV_FILE=0\n'
} >> "$GITHUB_ENV"

# Copiar únicamente archivos versionados del commit que se está probando.
git -C "$workspace" archive --format=tar "$GITHUB_SHA" backend |
  tar --same-permissions -xf - -C "$context"

[[ -f "$backend/package-lock.json" && -f "$backend/compose.yaml" ]] ||
  fail "La copia temporal no contiene los archivos requeridos."

# La infraestructura de CI deberá generar sus propios secretos.
for private_file in \
  .env \
  certs/ca.key \
  certs/server.key \
  certs/api.key \
  certs/test-node.key \
  infra/emqx/local/auth-bootstrap.json
do
  [[ ! -e "$backend/$private_file" && ! -L "$backend/$private_file" ]] ||
    fail "El commit contiene material privado que CI no debe reutilizar."
done

mkdir -p -- "$reports"
printf 'Contexto temporal preparado para el proyecto %s\n' "$project"
