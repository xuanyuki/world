#!/usr/bin/env bash
# Run after Compose has built and tested the image on a Linux amd64 runner.
set -euo pipefail

bundle=${1:?Usage: bash tools/pack-offline.sh NEW_DIRECTORY}
image=world-island:local
if [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image") != linux/amd64 ]]; then
  echo 'Expected a linux/amd64 image' >&2
  exit 1
fi

# Require a fresh directory so uploading hidden files can only include our example.
mkdir -- "$bundle"
cp .env.example docs/OFFLINE.md "$bundle/"
# Keep the original port substitutions and avoid exporting CI paths or project names.
sed '/^    build: \.$/d' compose.yaml > "$bundle/compose.yaml"
if grep -Eq '^[[:space:]]*build:' "$bundle/compose.yaml" ||
   [[ $(docker compose -f "$bundle/compose.yaml" config --images) != "$image" ]]; then
  echo 'Offline Compose must use only the bundled image, with no build context' >&2
  exit 1
fi

docker image save "$image" | gzip -n > "$bundle/world-island.tar.gz"
cd "$bundle"
sha256sum world-island.tar.gz compose.yaml .env.example OFFLINE.md > SHA256SUMS
sha256sum -c SHA256SUMS
