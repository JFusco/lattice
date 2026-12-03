#!/bin/sh
set -eu
if [ "$(graphify --version 2>/dev/null || true)" != 'graphify 0.9.105' ]; then
  envdir="${LATTICE_GRAPHIFY_ENV:-${LATTICE_HOME:-$HOME/.lattice}/tools/graphify-0.9.105}"
  if [ ! -x "$envdir/bin/graphify" ]; then
    python3 -m venv "$envdir"
    "$envdir/bin/pip" install 'graphifyy[sql]==0.9.105'
  fi
  PATH="$envdir/bin:$PATH"
  export PATH
fi
test "$(graphify --version)" = 'graphify 0.9.105'
PYTHONHASHSEED=0 GRAPHIFY_MAX_WORKERS=1 node scripts/graphify/refresh.cjs --build
