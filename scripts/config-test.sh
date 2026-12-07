#!/usr/bin/env bash
set -euo pipefail
command -v node >/dev/null || { printf 'FAIL Node.js 18 or later is required\n' >&2; exit 1; }
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
exec node "$script_dir/config-test.mjs" "$@"
