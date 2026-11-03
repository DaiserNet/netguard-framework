#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ "${GITHUB_ACTIONS:-}" == "true" && "${RUNNER_OS:-}" == "Linux" ]] ||
  fail "Este script requiere GitHub Actions en Linux."

for tool in node docker realpath timeout date; do
  command -v "$tool" >/dev/null ||
    fail "Falta una herramienta requerida: $tool"
done

for variable in GITHUB_REPOSITORY_ID GITHUB_RUN_ID GITHUB_RUN_ATTEMPT; do
  [[ "${!variable:-}" =~ ^[0-9]+$ ]] ||
    fail "Identificador de ejecución inválido: $variable"
done

for variable in GITHUB_WORKSPACE RUNNER_TEMP NETGUARD_INTEGRATION_DIR NETGUARD_BACKEND_DIR NETGUARD_REPORT_DIR; do
  value="${!variable:-}"
  [[ -n "$value" && "$value" != *$'\n'* && "$value" != *$'\r'* ]] ||
    fail "Variable de contexto inválida: $variable"
done

[[ "${GITHUB_SHA:-}" =~ ^[0-9a-fA-F]{40}$ ]] ||
  fail "Falta el SHA que se debe probar."

project="netguard-ci-it-${GITHUB_REPOSITORY_ID}-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
workspace="$(realpath -e -- "$GITHUB_WORKSPACE")"
context="$(realpath -e -- "$RUNNER_TEMP")/$project"
backend="$context/backend"
reports="$workspace/reports/integration/$project"

[[ "$NETGUARD_INTEGRATION_DIR" == "$context" &&
   "$NETGUARD_BACKEND_DIR" == "$backend" &&
   "$NETGUARD_REPORT_DIR" == "$reports" &&
   "${COMPOSE_PROJECT_NAME:-}" == "$project" ]] ||
  fail "El contexto recibido no corresponde a esta ejecución."

for directory in "$context" "$backend" "$reports"; do
  [[ -d "$directory" && ! -L "$directory" && -O "$directory" &&
     "$(realpath -e -- "$directory")" == "$directory" ]] ||
    fail "Un directorio de integración no es propio y verificable."
done

for marker_name in .netguard-ci-project .netguard-ci-services-ready; do
  marker="$context/$marker_name"
  [[ -f "$marker" && ! -L "$marker" && -O "$marker" &&
     "$(cat -- "$marker")" == "$project" ]] ||
    fail "El contexto o los servicios todavía no están preparados."
done

[[ "${COMPOSE_FILE:-}" == "$backend/compose.yaml" &&
   "${COMPOSE_ENV_FILES:-}" == "$backend/.env" &&
   "${COMPOSE_PATH_SEPARATOR:-}" == ":" &&
   "${COMPOSE_PROFILES:-}" == "" &&
   "${COMPOSE_DISABLE_ENV_FILE:-}" == "0" ]] ||
  fail "Compose no está limitado a la configuración temporal."

[[ "${NODE_ENV:-}" == "test" &&
   "${POSTGRES_USER:-}" == "netguard_ci" &&
   "${POSTGRES_DB:-}" == "netguard_ci" &&
   "${POSTGRES_PASSWORD:-}" =~ ^[0-9a-f]{64}$ ]] ||
  fail "La configuración de PostgreSQL no corresponde a CI."

expected_database_url="postgresql://netguard_ci:${POSTGRES_PASSWORD}@127.0.0.1:15432/netguard_ci"

[[ "${DATABASE_URL:-}" == "$expected_database_url" &&
   "${LAB_BIND_ADDRESS:-}" == "127.0.0.1" &&
   "${POSTGRES_PORT:-}" == "15432" &&
   "${MQTT_PORT:-}" == "18883" &&
   "${MQTT_URL:-}" == "mqtts://127.0.0.1:18883" ]] ||
  fail "Las verificaciones deben utilizar exclusivamente la infraestructura de CI."

[[ -f "$backend/dist/main.js" && -d "$backend/node_modules" ]] ||
  fail "Primero deben instalarse las dependencias y compilarse el backend."

scripts=(
  verify-postgres-persistence.cjs
  verify-node-registration.cjs
  verify-auth.cjs
  verify-test-cases.cjs
  verify-topology.cjs
  verify-audit-evidence.cjs
  verify-execution-evaluation.cjs
  verify-audit-history.cjs
  verify-realtime.cjs
  verify-mqtt.cjs
  verify-test-execution-mqtt.cjs
  verify-telemetry-mqtt.cjs
)

# Bloquear si cambia el inventario, para evitar omitir scripts nuevos.
shopt -s nullglob
discovered=("$backend"/scripts/verify-*.cjs)

[[ "${#discovered[@]}" -eq "${#scripts[@]}" ]] ||
  fail "Cambió el inventario de verificaciones; hay que revisar la lista."

for script in "${scripts[@]}"; do
  script_path="$backend/scripts/$script"
  [[ -f "$script_path" && ! -L "$script_path" && -O "$script_path" &&
     "$(realpath -e -- "$script_path")" == "$script_path" ]] ||
    fail "Falta una verificación regular y verificable: $script"
done

csv="$reports/results.csv"

# Crear el informe una sola vez, sin sobrescribir resultados anteriores.
(
  set -o noclobber
  printf '%s\n' \
    'script,exit_code,duration_seconds,limit_seconds,result,sha' > "$csv"
)

active_timeout_pid=''

interrupt() {
  local signal_exit_code="$1"
  trap '' INT TERM

  printf 'Ejecución interrumpida; deteniendo la verificación activa.\n' >&2

  if [[ -n "$active_timeout_pid" ]]; then
    if kill -TERM "$active_timeout_pid" 2>/dev/null; then
      if wait "$active_timeout_pid"; then
        printf 'Supervisor detenido con código 0.\n' >&2
      else
        printf 'Supervisor detenido con código %s.\n' "$?" >&2
      fi
    fi
  fi

  exit "$signal_exit_code"
}

trap 'interrupt 130' INT
trap 'interrupt 143' TERM

cd -- "$backend"
failed_count=0
executed=0

for script in "${scripts[@]}"; do
  limit_seconds=180

  if [[ "$script" == "verify-postgres-persistence.cjs" ]]; then
    limit_seconds=450
  fi

  printf '::group::%s\n' "$script"
  started="$(date +%s)"

  timeout --kill-after=10s "${limit_seconds}s" \
    node "$backend/scripts/$script" &
  active_timeout_pid=$!

  if wait "$active_timeout_pid"; then
    exit_code=0
  else
    exit_code=$?
  fi

  active_timeout_pid=''
  finished="$(date +%s)"
  duration_seconds=$((finished - started))
  executed=$((executed + 1))

  case "$exit_code" in
    0) result=PASS ;;
    124) result=TIMEOUT ;;
    137) result=KILLED ;;
    125|126|127) result=ERROR ;;
    *) result=FAIL ;;
  esac

  printf '%s,%s,%s,%s,%s,%s\n' \
    "$script" "$exit_code" "$duration_seconds" \
    "$limit_seconds" "$result" "$GITHUB_SHA" >> "$csv"

    if [[ "$script" == "verify-mqtt.cjs" && "$exit_code" -ne 0 ]]; then
    printf 'Logs recientes de EMQX para diagnosticar la verificación MQTT:\n'

    if diagnostic_emqx_container="$(docker compose \
      --project-name "$project" \
      --file "$backend/compose.yaml" \
      --env-file "$backend/.env" \
      ps --all --quiet emqx)"; then
      if [[ "$diagnostic_emqx_container" =~ ^[a-f0-9]{12,64}$ ]]; then
        if ! docker container logs --tail 100 "$diagnostic_emqx_container"; then
          printf 'No se pudieron obtener los logs de EMQX.\n' >&2
        fi
      else
        printf 'No se encontró un único contenedor de EMQX.\n' >&2
      fi
    else
      printf 'No se pudo identificar el contenedor de EMQX.\n' >&2
    fi
  fi

  printf '%s: %s (código %s, %ss)\n' \
    "$script" "$result" "$exit_code" "$duration_seconds"
  printf '::endgroup::\n'

  if [[ "$exit_code" -ne 0 ]]; then
    failed_count=$((failed_count + 1))
  fi
done

printf 'Verificaciones completadas: %s. Fallidas: %s.\n' \
  "$executed" "$failed_count"

if [[ "$failed_count" -ne 0 ]]; then
  exit 1
fi
