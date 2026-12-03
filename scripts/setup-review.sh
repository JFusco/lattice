#!/bin/sh
set -eu
root="${LATTICE_HOME:-$HOME/.lattice}/tools/agent-review-workflows"
pin=53ff577a6f6a234869403d852196e55c52d6496b
if [ ! -d "$root/.git" ]; then
  mkdir -p "$(dirname "$root")"
  git clone --quiet https://github.com/JFusco/agent-review-workflows.git "$root"
  git -C "$root" checkout --quiet --detach "$pin"
fi
test "$(git -C "$root" rev-parse HEAD)" = "$pin"
python3 -m venv "$root/.venv"
"$root/.venv/bin/pip" install --disable-pip-version-check -r "$root/requirements.txt"
