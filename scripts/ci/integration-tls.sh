#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() {
  printf 'ERROR: %s\n' "$*" >&2
  exit 1
}

[[ "${GITHUB_ACTIONS:-}" == "true" && "${RUNNER_OS:-}" == "Linux" ]] ||
  fail "Este script requiere GitHub Actions en Linux."

for tool in docker node npm realpath setfacl timeout; do
  command -v "$tool" >/dev/null ||
    fail "Falta una herramienta requerida: $tool"
done

for variable in GITHUB_REPOSITORY_ID GITHUB_RUN_ID GITHUB_RUN_ATTEMPT; do
  [[ "${!variable:-}" =~ ^[0-9]+$ ]] ||
    fail "Identificador de ejecución inválido: $variable"
done

for variable in RUNNER_TEMP GITHUB_ENV NETGUARD_INTEGRATION_DIR NETGUARD_BACKEND_DIR; do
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

[[ -f "$GITHUB_ENV" && ! -L "$GITHUB_ENV" && -w "$GITHUB_ENV" ]] ||
  fail "GITHUB_ENV no está disponible para escritura."

[[ -f "$backend/.env" && ! -L "$backend/.env" && -O "$backend/.env" ]] ||
  fail "Falta la configuración temporal."

[[ -d "$backend/node_modules" && ! -L "$backend/node_modules" ]] ||
  fail "Primero deben instalarse las dependencias en la copia temporal."

cd -- "$backend"

# Reutilizar el generador existente de certificados y autenticación.
npm run mqtt:setup

compose=(
  docker compose
  --project-name "$project"
  --file "$backend/compose.yaml"
  --env-file "$backend/.env"
)

# Obtener la imagen del Compose sin imprimir su configuración con secretos.
emqx_image="$(
  "${compose[@]}" config --format json |
    node -e '
      let input = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", chunk => { input += chunk; });
      process.stdin.on("end", () => {
        try {
          const image = JSON.parse(input).services.emqx.image;
          if (typeof image !== "string" || !image) throw new Error();
          process.stdout.write(image);
        } catch {
          console.error("No se pudo identificar la imagen de EMQX.");
          process.exitCode = 1;
        }
      });
    '
)"

[[ "$emqx_image" =~ ^[a-zA-Z0-9][a-zA-Z0-9._:/@+-]*$ ]] ||
  fail "La referencia de la imagen de EMQX no es válida."

timeout --kill-after=10s 180s docker pull "$emqx_image"

emqx_image_id="$(docker image inspect "$emqx_image" --format '{{.Id}}')"
[[ "$emqx_image_id" =~ ^sha256:[a-f0-9]{64}$ ]] ||
  fail "No se pudo determinar el ID de la imagen."

# Consultar el UID configurado en esa misma imagen.
emqx_uid="$(
  docker run --rm \
    --name "${project}-emqx-uid" \
    --network none \
    --label "com.docker.compose.project=$project" \
    --entrypoint id \
    "$emqx_image_id" -u
)"

[[ "$emqx_uid" =~ ^[0-9]+$ && "$emqx_uid" != "0" ]] ||
  fail "EMQX debe utilizar un UID válido distinto de root."

# Dar lectura únicamente sobre los archivos privados que necesita EMQX.
for private_file in \
  "$backend/certs/server.key" \
  "$backend/infra/emqx/local/auth-bootstrap.json"
do
  [[ -f "$private_file" && ! -L "$private_file" && -O "$private_file" &&
     "$(realpath -e -- "$private_file")" == "$private_file" ]] ||
    fail "Un archivo privado no pertenece al contexto esperado."

  setfacl -m "u:${emqx_uid}:r--" -- "$private_file"
done

# Comprobar lectura real con el usuario de la imagen y montajes de solo lectura.
docker run --rm \
  --name "${project}-emqx-read-check" \
  --network none \
  --label "com.docker.compose.project=$project" \
  --mount "type=bind,src=$backend/certs/ca.crt,dst=/ci/ca.crt,readonly" \
  --mount "type=bind,src=$backend/certs/server.crt,dst=/ci/server.crt,readonly" \
  --mount "type=bind,src=$backend/certs/server.key,dst=/ci/server.key,readonly" \
  --mount "type=bind,src=$backend/infra/emqx/local/auth-bootstrap.json,dst=/ci/auth-bootstrap.json,readonly" \
  --mount "type=bind,src=$backend/infra/emqx/emqx.conf,dst=/ci/emqx.conf,readonly" \
  --mount "type=bind,src=$backend/infra/emqx/acl.conf,dst=/ci/acl.conf,readonly" \
  --entrypoint /bin/sh \
  "$emqx_image_id" -ec '
    test "$(id -u)" -ne 0
    for file in /ci/ca.crt /ci/server.crt /ci/server.key /ci/auth-bootstrap.json /ci/emqx.conf /ci/acl.conf
    do
      test -s "$file"
      cat "$file" > /dev/null
    done
  '

{
  printf 'NETGUARD_EMQX_IMAGE=%s\n' "$emqx_image"
  printf 'NETGUARD_EMQX_IMAGE_ID=%s\n' "$emqx_image_id"
  printf 'NETGUARD_EMQX_UID=%s\n' "$emqx_uid"
} >> "$GITHUB_ENV"

printf 'Certificados preparados y lectura de EMQX verificada para UID %s\n' "$emqx_uid"
