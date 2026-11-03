#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ "${GITHUB_ACTIONS:-}" == "true" && "${RUNNER_OS:-}" == "Linux" ]] ||
  fail "Este script requiere GitHub Actions en Linux."

for tool in docker realpath; do
  command -v "$tool" >/dev/null ||
    fail "Falta una herramienta requerida: $tool"
done

for variable in GITHUB_REPOSITORY_ID GITHUB_RUN_ID GITHUB_RUN_ATTEMPT; do
  [[ "${!variable:-}" =~ ^[0-9]+$ ]] ||
    fail "Identificador de ejecución inválido: $variable"
done

for variable in GITHUB_WORKSPACE RUNNER_TEMP; do
  value="${!variable:-}"
  [[ -n "$value" && "$value" != *$'\n'* && "$value" != *$'\r'* ]] ||
    fail "Variable de contexto inválida: $variable"
done

workspace="$(realpath -e -- "$GITHUB_WORKSPACE")"
temp_root="$(realpath -e -- "$RUNNER_TEMP")"

[[ "$temp_root" != "$workspace" && "$temp_root" != "$workspace/"* ]] ||
  fail "RUNNER_TEMP debe estar fuera del checkout."

project="netguard-ci-it-${GITHUB_REPOSITORY_ID}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
context="$temp_root/$project"
marker="$context/.netguard-ci-project"

[[ "${NETGUARD_INTEGRATION_DIR:-$context}" == "$context" ]] ||
  fail "El contexto recibido no coincide con esta ejecución."

[[ "${COMPOSE_PROJECT_NAME:-$project}" == "$project" ]] ||
  fail "El proyecto recibido no coincide con esta ejecución."

# Consultar únicamente recursos etiquetados con el proyecto exacto.
snapshot_resources() {
  ci_containers="$(docker container ls --all --quiet \
    --filter "label=com.docker.compose.project=$project")" ||
    fail "No se pudieron consultar los contenedores."

  ci_networks="$(docker network ls --quiet \
    --filter "label=com.docker.compose.project=$project")" ||
    fail "No se pudieron consultar las redes."

  ci_volumes="$(docker volume ls --quiet \
    --filter "label=com.docker.compose.project=$project")" ||
    fail "No se pudieron consultar los volúmenes."
}

snapshot_resources

# Una inicialización que no creó contexto tampoco debe dejar recursos.
if [[ ! -e "$context" && ! -L "$context" ]]; then
  [[ -z "$ci_containers" && -z "$ci_networks" && -z "$ci_volumes" ]] ||
    fail "Hay recursos sin contexto verificable; requieren revisión."

  printf 'No hay contexto ni recursos de esta ejecución que retirar.\n'
  exit 0
fi

# Verificar ruta, propietario y marcador antes de cualquier eliminación.
[[ -d "$context" && ! -L "$context" && -O "$context" ]] ||
  fail "El contexto no es un directorio propio y verificable."

[[ "$(realpath -e -- "$context")" == "$context" ]] ||
  fail "La ruta del contexto atraviesa un enlace."

[[ -f "$marker" && ! -L "$marker" && -O "$marker" ]] ||
  fail "Falta un marcador propio y verificable."

[[ "$(cat -- "$marker")" == "$project" ]] ||
  fail "El marcador no corresponde a esta ejecución."

if [[ -n "$ci_containers" ]]; then
  mapfile -t resource_ids <<< "$ci_containers"
  docker container stop --timeout 20 -- "${resource_ids[@]}"
  docker container rm --volumes -- "${resource_ids[@]}"
fi

if [[ -n "$ci_networks" ]]; then
  mapfile -t resource_ids <<< "$ci_networks"
  docker network rm -- "${resource_ids[@]}"
fi

if [[ -n "$ci_volumes" ]]; then
  mapfile -t resource_ids <<< "$ci_volumes"
  docker volume rm -- "${resource_ids[@]}"
fi

snapshot_resources
[[ -z "$ci_containers" && -z "$ci_networks" && -z "$ci_volumes" ]] ||
  fail "La limpieza dejó recursos de Docker pendientes."

# El contexto contiene las credenciales y certificados temporales.
rm -rf -- "$context"

[[ ! -e "$context" && ! -L "$context" ]] ||
  fail "No se pudo retirar el contexto temporal."

printf 'Limpieza completada para el proyecto %s\n' "$project"
