#!/bin/sh
set -eu
envdir="${LATTICE_GRAPHIFY_ENV:-${LATTICE_HOME:-$HOME/.lattice}/tools/graphify}"
if [ ! -x "$envdir/bin/graphify" ]; then
  python3 -m venv "$envdir"
  "$envdir/bin/pip" install 'graphifyy[sql]==0.9.36'
fi
"$envdir/bin/python" -c 'from importlib.metadata import version; assert version("graphifyy") == "0.9.36"'
PYTHONHASHSEED=0 "$envdir/bin/graphify" extract . --code-only --force

node scripts/verify-code-map.mjs
