#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ "${GITHUB_ACTIONS:-}" == "true" && "${RUNNER_OS:-}" == "Linux" ]] ||
  fail "Este script requiere GitHub Actions en Linux."

for tool in docker npm realpath ss timeout; do
  command -v "$tool" >/dev/null ||
    fail "Falta una herramienta requerida: $tool"
done

for variable in GITHUB_REPOSITORY_ID GITHUB_RUN_ID GITHUB_RUN_ATTEMPT; do
  [[ "${!variable:-}" =~ ^[0-9]+$ ]] ||
    fail "Identificador de ejecución inválido: $variable"
done

for variable in RUNNER_TEMP NETGUARD_INTEGRATION_DIR NETGUARD_BACKEND_DIR; do
  value="${!variable:-}"
  [[ -n "$value" && "$value" != *$'\n'* && "$value" != *$'\r'* ]] ||
    fail "Variable de contexto inválida: $variable"
done

project="netguard-ci-it-${GITHUB_REPOSITORY_ID}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
context="$(realpath -e -- "$RUNNER_TEMP")/$project"
backend="$context/backend"
marker="$context/.netguard-ci-project"

[[ "$NETGUARD_INTEGRATION_DIR" == "$context" &&
   "$NETGUARD_BACKEND_DIR" == "$backend" &&
   "${COMPOSE_PROJECT_NAME:-}" == "$project" ]] ||
  fail "El contexto recibido no corresponde a esta ejecución."

for directory in "$context" "$backend"; do
  [[ -d "$directory" && ! -L "$directory" && -O "$directory" &&
     "$(realpath -e -- "$directory")" == "$directory" ]] ||
    fail "El directorio temporal no es propio y verificable."
done

[[ -f "$marker" && ! -L "$marker" && -O "$marker" &&
   "$(cat -- "$marker")" == "$project" ]] ||
  fail "El marcador no corresponde a esta ejecución."

[[ "${COMPOSE_FILE:-}" == "$backend/compose.yaml" &&
   "${COMPOSE_ENV_FILES:-}" == "$backend/.env" &&
   "${COMPOSE_PATH_SEPARATOR:-}" == ":" &&
   "${COMPOSE_PROFILES:-}" == "" &&
   "${COMPOSE_DISABLE_ENV_FILE:-}" == "0" ]] ||
  fail "Compose no está limitado a la configuración temporal."

[[ "${LAB_BIND_ADDRESS:-}" == "127.0.0.1" &&
   "${POSTGRES_PORT:-}" == "15432" &&
   "${MQTT_PORT:-}" == "18883" &&
   "${MQTT_URL:-}" == "mqtts://127.0.0.1:18883" ]] ||
  fail "Los servicios deben utilizar las direcciones y puertos de CI."

[[ "${NODE_ENV:-}" == "test" &&
   "${POSTGRES_USER:-}" == "netguard_ci" &&
   "${POSTGRES_DB:-}" == "netguard_ci" &&
   "${POSTGRES_PASSWORD:-}" =~ ^[0-9a-f]{64}$ ]] ||
  fail "La configuración de PostgreSQL no corresponde a CI."

expected_database_url="postgresql://netguard_ci:${POSTGRES_PASSWORD}@127.0.0.1:15432/netguard_ci"

[[ "${DATABASE_URL:-}" == "$expected_database_url" ]] ||
  fail "DATABASE_URL no coincide con PostgreSQL temporal."

[[ "${NETGUARD_EMQX_IMAGE_ID:-}" =~ ^sha256:[a-f0-9]{64}$ &&
   -n "${NETGUARD_EMQX_IMAGE:-}" ]] ||
  fail "Falta la imagen de EMQX comprobada en el paso de TLS."

# Detectar recursos de CI pendientes antes de crear infraestructura nueva.
for kind in container network volume; do
  list_args=("$kind" ls --quiet --filter "label=com.docker.compose.project")
  template='{{index .Labels "com.docker.compose.project"}}'

  if [[ "$kind" == "container" ]]; then
    list_args+=(--all)
    template='{{index .Config.Labels "com.docker.compose.project"}}'
  fi

  resource_ids="$(docker "${list_args[@]}")"
  [[ -n "$resource_ids" ]] || continue

  mapfile -t inspect_ids <<< "$resource_ids"
  previous_projects="$(docker "$kind" inspect \
    --format "$template" -- "${inspect_ids[@]}")"

  while IFS= read -r previous_project; do
    if [[ "$previous_project" == "netguard-ci-it-${GITHUB_REPOSITORY_ID}-"* ]]; then
      fail "Hay recursos de CI pendientes que requieren revisión: $previous_project"
    fi
  done <<< "$previous_projects"
done

listeners="$(ss -H -ltn '( sport = :15432 or sport = :18883 )')"
[[ -z "$listeners" ]] ||
  fail "Los puertos 15432 o 18883 están ocupados."

cd -- "$backend"

compose=(
  docker compose
  --project-name "$project"
  --file "$backend/compose.yaml"
  --env-file "$backend/.env"
)

"${compose[@]}" config --quiet

# Conservar la imagen de EMQX usada para comprobar permisos.
current_emqx_image_id="$(docker image inspect "$NETGUARD_EMQX_IMAGE" --format '{{.Id}}')"

[[ "$current_emqx_image_id" == "$NETGUARD_EMQX_IMAGE_ID" ]] ||
  fail "La imagen de EMQX cambió después de comprobar sus permisos."

timeout --kill-after=10s 180s "${compose[@]}" pull postgres

if timeout --kill-after=10s 240s "${compose[@]}" up \
  --detach --wait --wait-timeout 180 --pull never postgres emqx; then
  printf 'Healthchecks de PostgreSQL y EMQX completados.\n'
else
  startup_exit_code=$?
  printf 'El arranque falló con código %s. Diagnóstico de EMQX:\n' \
    "$startup_exit_code" >&2

  if diagnostic_emqx_container="$("${compose[@]}" ps --all --quiet emqx)"; then
    if [[ "$diagnostic_emqx_container" =~ ^[a-f0-9]{12,64}$ ]]; then
      if ! docker container inspect "$diagnostic_emqx_container" \
        --format 'Estado={{.State.Status}} Error={{json .State.Error}} Salud={{json .State.Health}}'; then
        printf 'No se pudo consultar el estado de EMQX.\n' >&2
      fi

      if ! docker container logs --tail 100 "$diagnostic_emqx_container"; then
        printf 'No se pudieron obtener los logs de EMQX.\n' >&2
      fi
    else
      printf 'No se encontró un único contenedor de EMQX.\n' >&2
    fi
  else
    printf 'No se pudo identificar el contenedor de EMQX.\n' >&2
  fi

  exit "$startup_exit_code"
fi

emqx_container="$("${compose[@]}" ps --all --quiet emqx)"
[[ "$emqx_container" =~ ^[a-f0-9]{12,64}$ ]] ||
  fail "No se pudo identificar el contenedor de EMQX."

running_emqx_image_id="$(docker container inspect "$emqx_container" --format '{{.Image}}')"

[[ "$running_emqx_image_id" == "$NETGUARD_EMQX_IMAGE_ID" ]] ||
  fail "EMQX no está ejecutando la imagen comprobada."

timeout --kill-after=10s 120s npm run prisma:migrate:deploy

printf '%s\n' "$project" > "$context/.netguard-ci-services-ready"
printf 'Servicios temporales saludables y migraciones aplicadas.\n'
