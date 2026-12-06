#!/bin/bash
# Builds the plugin and packages it like JPRM: artifacts/genres-section_<version>.zip containing the assembly and
# meta.json. Prints the path of the zip and its MD5 checksum (the one expected by the repository manifest).
#
#   scripts/package.sh <version or tag> [changelog file]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(node "$ROOT/scripts/manifest.js" version "${1:?Usage: scripts/package.sh <version> [changelog file]}")"
CHANGELOG="${2:-}"
OUT="$ROOT/artifacts"
STAGE="$OUT/genres-section_$VERSION"
ZIP="$OUT/genres-section_$VERSION.zip"

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

dotnet publish "$ROOT/Jellyfin.Plugin.GenresSection/Jellyfin.Plugin.GenresSection.csproj" -c Release \
    -p:Version="$VERSION" -p:AssemblyVersion="$VERSION" -p:FileVersion="$VERSION" \
    -o "$STAGE/publish" > "$OUT/build-$VERSION.log"

# Only the plugin assembly (listed in build.yaml): Jellyfin provides its own assemblies and Newtonsoft.Json.
cp "$STAGE/publish/Jellyfin.Plugin.GenresSection.dll" "$STAGE/"
rm -rf "$STAGE/publish"

if [ -n "$CHANGELOG" ]; then
    node "$ROOT/scripts/manifest.js" meta --version "$VERSION" --changelog-file "$CHANGELOG" > "$STAGE/meta.json"
else
    node "$ROOT/scripts/manifest.js" meta --version "$VERSION" > "$STAGE/meta.json"
fi

(cd "$STAGE" && zip -q -X "$ZIP" Jellyfin.Plugin.GenresSection.dll meta.json)
rm -rf "$STAGE"

echo "zip=$ZIP"
echo "checksum=$(md5sum "$ZIP" | cut -d' ' -f1)"
echo "version=$VERSION"
