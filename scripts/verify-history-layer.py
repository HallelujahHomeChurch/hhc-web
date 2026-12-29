#!/usr/bin/env python3
"""Verify composition preserves the exact admitted app layers and config."""
import gzip
import hashlib
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile


def docker(*args):
    return subprocess.check_output(["docker", *args])


def inspect(image):
    result = json.loads(docker("image", "inspect", image))
    if len(result) != 1:
        raise ValueError("Unexpected image inspection")
    return result[0]


def archive_config(archive, image):
    entries = json.load(archive.extractfile("manifest.json"))
    matches = [entry for entry in entries if image in (entry.get("RepoTags") or [])]
    if len(matches) != 1:
        raise ValueError("Unexpected image archive tag")
    entry = matches[0]
    config = archive.extractfile(entry["Config"]).read()
    metadata = json.loads(config)
    if metadata.get("os") != "linux" or metadata.get("architecture") != "amd64":
        raise ValueError("Expected linux/amd64 image configuration")
    return "sha256:" + hashlib.sha256(config).hexdigest(), entry


def verify_serving(image, expected):
    if not re.fullmatch(r"alive\.azurecr\.io/alive/hhc-web@sha256:[0-9a-f]{64}", image) or not re.fullmatch(r"sha256:[0-9a-f]{64}", expected):
        raise ValueError("Immutable registry config verification required")
    def raw(reference):
        return json.loads(docker("buildx", "imagetools", "inspect", "--raw", reference))
    manifest = raw(image)
    if "manifests" in manifest:
        runtime = [entry for entry in manifest["manifests"] if entry.get("platform") == {"os": "linux", "architecture": "amd64"}]
        if len(runtime) != 1:
            raise ValueError("Expected one linux/amd64 registry image")
        digest = runtime[0]["digest"]
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
            raise ValueError("Invalid registry image digest")
        for entry in manifest["manifests"]:
            if entry is not runtime[0] and (entry.get("platform") != {"os": "unknown", "architecture": "unknown"}
                    or entry.get("annotations", {}).get("vnd.docker.reference.type") != "attestation-manifest"
                    or entry.get("annotations", {}).get("vnd.docker.reference.digest") != digest):
                raise ValueError("Unexpected registry index entry")
        manifest = raw(image.split("@", 1)[0] + "@" + digest)
    if manifest.get("config", {}).get("digest") != expected:
        raise ValueError("Immutable registry config does not match verified image")
    print(f"Verified registry image {image} config {expected}")


def valid_asset(name):
    return re.fullmatch(r"chunks/(?:turbopack-)?[a-z0-9_-]{13}\.(?:js|css)|media/[\w.-]+\.[a-z0-9_-]{13}\.(?:woff2?|png|jpe?g|webp|avif|ico|svg)", name, flags=re.ASCII)


def verify_layer(layer, existing):
    additions = set()
    bytes_retained = 0
    manifest = None
    for member in layer:
        name = member.name.removeprefix("./").rstrip("/")
        if member.isdir() and name in {"app", "app/.next", "app/.next/static", "app/.next/static/chunks", "app/.next/static/media"}:
            continue
        if not member.isfile():
            raise ValueError("Unexpected history layer entry type")
        if name == "app/retained-static.json" and manifest is None and member.size <= 1024 * 1024:
            manifest = json.load(layer.extractfile(member))
            continue
        asset = name.removeprefix("app/.next/static/")
        if asset == name or not valid_asset(asset) or asset in existing or asset in additions:
            raise ValueError("History layer may only add new hashed static assets")
        additions.add(asset)
        bytes_retained += member.size
    if bytes_retained > 24 * 1024 * 1024 or manifest != sorted(additions):
        raise ValueError("Invalid retained history bound or manifest")
    return len(additions), bytes_retained


def static_manifest(image):
    script = Path(__file__).with_name("current-static-manifest.mjs").resolve()
    return json.loads(docker(
        "run", "--rm", "--network", "none", "--read-only", "--entrypoint", "/nodejs/bin/node",
        "-v", f"{script}:/current-static-manifest.mjs:ro", image, "/current-static-manifest.mjs"))


def main(base, image):
    original, composed = inspect(base), inspect(image)
    base_layers = original["RootFS"]["Layers"]
    layers = composed["RootFS"]["Layers"]
    if (composed["Config"] != original["Config"] or original["Os"] != "linux" or original["Architecture"] != "amd64"
            or composed["Os"] != original["Os"] or composed["Architecture"] != original["Architecture"]
            or not (layers == base_layers or layers[:-1] == base_layers)):
        raise ValueError("Runtime config or admitted app layers changed")
    existing = static_manifest(base)
    admitted = Path(os.environ["RUNNER_TEMP"]) / "ci-image" / "STATIC_MANIFEST"
    if admitted.exists() and json.loads(admitted.read_text()) != existing:
        raise ValueError("Loaded base static bytes differ from signed CI manifest")
    current = static_manifest(image)
    if any(current.get(key) != digest for key, digest in existing.items()):
        raise ValueError("Existing current static bytes changed")
    with tempfile.TemporaryDirectory() as folder:
        path = folder + "/derived.tar"
        subprocess.run(["docker", "image", "save", "-o", path, image], check=True)
        with tarfile.open(path) as archive:
            digest, entry = archive_config(archive, image)
            config = json.load(archive.extractfile(entry["Config"]))
            if config["rootfs"]["diff_ids"] != layers or len(entry["Layers"]) != len(layers):
                raise ValueError("Unexpected derived image manifest")
            count, retained_bytes = 0, 0
            if layers != base_layers:
                raw = archive.extractfile(entry["Layers"][-1])
                compressed = raw.read(2) == b"\x1f\x8b"
                raw.seek(0)
                with gzip.GzipFile(fileobj=raw) if compressed else raw as content:
                    digest_hash = hashlib.sha256()
                    for chunk in iter(lambda: content.read(1024 * 1024), b""):
                        digest_hash.update(chunk)
                    actual = "sha256:" + digest_hash.hexdigest()
                if actual != layers[-1]:
                    raise ValueError("History layer DiffID mismatch")
                with tarfile.open(fileobj=archive.extractfile(entry["Layers"][-1]), mode="r|*") as layer:
                    count, retained_bytes = verify_layer(layer, set(existing))
            if len(set(current) - set(existing)) != count:
                raise ValueError("Derived static tree differs from retained history layer")
    with open(os.path.join(os.environ["RUNNER_TEMP"], "derived-config-digest"), "w") as output:
        output.write(digest + "\n")
    print(f"CI base {original['Id']}, derived {composed['Id']}: added {count} retained files ({retained_bytes} bytes)")


if __name__ == "__main__":
    if sys.argv[1] == "--verify-serving":
        verify_serving(*sys.argv[2:])
    elif sys.argv[1] == "--config":
        with tarfile.open(sys.argv[2]) as archive:
            print(archive_config(archive, sys.argv[3])[0])
    else:
        main(*sys.argv[1:])
