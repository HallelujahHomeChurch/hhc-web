#!/usr/bin/env bash
set -euo pipefail
base=${1:?base image required}
image=${2:?destination image required}
shift 2
[[ $# -ge 1 && $# -le 3 ]]
args=(--build-arg "BASE_IMAGE=$base")
for i in 1 2 3; do
  args+=(--build-arg "HISTORY_$i=${1:-$base}")
  if [[ $# -gt 0 ]]; then shift; fi
done
# The single extra layer only contains previously published hashed static files.
docker build --network none "${args[@]}" -f Dockerfile.history -t "$image" .
python3 scripts/verify-history-layer.py "$base" "$image"
