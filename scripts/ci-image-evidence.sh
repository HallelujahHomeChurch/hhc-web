#!/usr/bin/env bash
set -euo pipefail
mode=${1:?mode required}
commit=${2:?tested commit required}
[[ "$commit" =~ ^[0-9a-f]{40}$ ]]
artifact="$RUNNER_TEMP/ci-image"
config_hash="$(node scripts/release-build-config.mjs)"
case "$mode" in
  save)
    mkdir "$artifact"
    [[ "$APP_RELEASE_ID" =~ ^[0-9a-f]{40}$ ]]
    archive="$RUNNER_TEMP/ci-images.tar"
    trap 'rm -f "$archive"' EXIT
    docker save -o "$archive" hhc-web:verify hhc-web:sourcemaps-verify
    image_id="$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:verify)"
    maps_id="$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:sourcemaps-verify)"
    printf 'commit=%s\nconfig=%s\nversion=%s\nimage=%s\nmaps=%s\nrun=%s\nattempt=%s\n' "$commit" "$config_hash" "$APP_RELEASE_ID" "$image_id" "$maps_id" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$artifact/PROVENANCE"
    docker run --rm --network none --read-only --entrypoint /nodejs/bin/node \
      -v "$PWD/scripts/current-static-manifest.mjs:/current-static-manifest.mjs:ro" hhc-web:verify /current-static-manifest.mjs > "$artifact/STATIC_MANIFEST"
    # The repository is public; even the runtime archive may contain private SDK code.
    gzip -n -c "$archive" | age -r "$CI_RELEASE_ARTIFACT_RECIPIENT" -o "$artifact/images.tar.gz.age"
    (cd "$artifact" && sha256sum PROVENANCE STATIC_MANIFEST images.tar.gz.age > SHA256SUMS)
    ;;
  load)
    [[ -n "$CI_RELEASE_ARTIFACT_IDENTITY" ]]
    (cd "$artifact" && sha256sum PROVENANCE STATIC_MANIFEST images.tar.gz.age | cmp - SHA256SUMS)
    mapfile -t provenance < "$artifact/PROVENANCE"
    [[ ${#provenance[@]} == 7 && "${provenance[0]}" == "commit=$commit" && "${provenance[1]}" == "config=$config_hash" && "${provenance[5]}" == "run=$TESTED_RUN" && "${provenance[6]}" == "attempt=$TESTED_ATTEMPT" ]]
    [[ "${provenance[2]}" =~ ^version=([0-9a-f]{40})$ ]]
    version="${BASH_REMATCH[1]}"
    [[ "$version" == "$(printf '%s:%s:%s' "$commit" "$TESTED_RUN" "$TESTED_ATTEMPT" | sha256sum | cut -c1-40)" ]]
    [[ "${provenance[3]}" =~ ^image=(sha256:[0-9a-f]{64})$ ]]
    image_id="${BASH_REMATCH[1]}"
    [[ "${provenance[4]}" =~ ^maps=(sha256:[0-9a-f]{64})$ ]]
    maps_id="${BASH_REMATCH[1]}"
    archive="$RUNNER_TEMP/ci-images.tar"
    trap 'rm -f "$archive"' EXIT
    # Authenticate the complete archive before Docker loads anything.
    printf '%s\n' "$CI_RELEASE_ARTIFACT_IDENTITY" | age -d -i - "$artifact/images.tar.gz.age" | gzip -d > "$archive"
    [[ "$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:verify)" == "$image_id" ]]
    [[ "$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:sourcemaps-verify)" == "$maps_id" ]]
    docker load -i "$archive"
    # Verify the actual loaded image's raw config bytes, across Docker storage implementations.
    docker save -o "$archive" hhc-web:verify hhc-web:sourcemaps-verify
    [[ "$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:verify)" == "$image_id" ]]
    [[ "$(python3 scripts/verify-history-layer.py --config "$archive" hhc-web:sourcemaps-verify)" == "$maps_id" ]]
    [[ "$(docker image inspect hhc-web:sourcemaps-verify --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$commit" ]]
    [[ "$(docker image inspect hhc-web:verify --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}')" == "$commit" ]]
    [[ "$(docker image inspect hhc-web:verify --format '{{ index .Config.Labels "org.hhc.release.id" }}')" == "$version" ]]
    printf 'APP_RELEASE_ID=%s\nVERIFIED_IMAGE_ID=%s\nVERIFIED_MAPS_ID=%s\n' "$version" "$image_id" "$maps_id" >> "$GITHUB_ENV"
    ;;
  *) exit 1 ;;
esac
