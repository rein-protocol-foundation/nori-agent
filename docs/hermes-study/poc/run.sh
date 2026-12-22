#!/bin/bash
set -eu
cd "$(dirname "$0")"
root=$(mktemp -d)
exec env -i HOME="$root" HERMES_HOME="$root/hermes" PATH="$PATH" PYTHONPATH="${H:?}" NORI="${NORI:?}" PYTHONDONTWRITEBYTECODE=1 HERMES_OFFLINE=1 "$PY" "$@"
