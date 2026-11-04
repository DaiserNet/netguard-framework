#!/usr/bin/env bash
# ESP-IDF supplied by Espressif EIM or a conventional IDF installation.
set -euo pipefail
project=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
activation=${NG_IDF_ACTIVATE:-${HOME}/.espressif/tools/activate_idf_v6.1.sh}
if [[ -f "$activation" ]]; then
    :
elif [[ -n "${IDF_PATH:-}" ]]; then
    activation="$IDF_PATH/export.sh"
else
    printf '%s\n' 'Set NG_IDF_ACTIVATE or activate ESP-IDF 6.1 before building.' >&2
    exit 1
fi
if [[ $# -eq 0 ]]; then set -- build; fi
# EIM recognizes sourcing by the shell's $0; a nested shell preserves that contract.
exec bash -c '
    source "$1" >/dev/null || exit
    shift
    cd "$1" || exit
    shift
    exec "$IDF_PYTHON_ENV_PATH/bin/python" "$IDF_PATH/tools/idf.py" "$@"
' bash "$activation" "$project" "$@"
