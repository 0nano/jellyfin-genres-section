#!/bin/bash
# End-to-end tests on a real Jellyfin 12.x server (Docker).
#
#   e2e/run.sh vanilla   Jellyfin + Genres Section only
#   e2e/run.sh ft        Jellyfin + Genres Section + File Transformation
#   e2e/run.sh hss       Jellyfin + Genres Section + File Transformation + Home Screen Sections
#   e2e/run.sh all       the three scenarios
#
# Environment: JELLYFIN_IMAGE (default jellyfin/jellyfin:12.4), PORT (default 8096), KEEP=1 to keep the server running,
# FT_SOURCE / HSS_SOURCE to use local checkouts of the third party plugins instead of cloning them.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
E2E="$ROOT/e2e"
WORK="$E2E/.work"
IMAGE="${JELLYFIN_IMAGE:-jellyfin/jellyfin:12.4}"
PORT="${PORT:-8096}"
SCENARIO="${1:-vanilla}"
JELLYFIN_NUGET_VERSION="${JELLYFIN_NUGET_VERSION:-12.4.0}"

case "$SCENARIO" in
    vanilla|ft|hss|all) ;;
    *) echo "Unknown scenario: $SCENARIO (vanilla, ft, hss or all)" >&2; exit 2 ;;
esac

if [ "$SCENARIO" = "all" ]; then
    "$0" vanilla
    "$0" ft
    "$0" hss
    exit 0
fi

mkdir -p "$WORK"

echo "==> Building the plugin"
dotnet publish "$ROOT/Jellyfin.Plugin.GenresSection/Jellyfin.Plugin.GenresSection.csproj" -c Release -p:Version=1.0.0.0 -o "$WORK/plugin" > "$WORK/build.log"

build_third_party() { # $1 name, $2 git url, $3 project path inside the repository, $4 source override
    local name="$1" url="$2" project="$3" source="${4:-}"
    if [ -z "$source" ]; then
        source="$WORK/src/$name"
        # The clones live inside this repository: stop its .editorconfig and Directory.Build.* from applying to them.
        mkdir -p "$WORK/src"
        printf 'root = true\n' > "$WORK/src/.editorconfig"
        printf '<Project />\n' > "$WORK/src/Directory.Build.props"
        printf '<Project />\n' > "$WORK/src/Directory.Build.targets"
        [ -d "$source" ] || git clone -q --depth 1 "$url" "$source"
    fi
    dotnet publish "$source/$project" -c Release -p:JellyfinVersion="$JELLYFIN_NUGET_VERSION" -o "$WORK/third-party/$name" > "$WORK/build-$name.log"
}

if [ ! -f "$WORK/media/.ready" ]; then
    echo "==> Generating the test media"
    mkdir -p "$WORK/media"
    docker run --rm -v "$WORK/media:/media" -v "$E2E/media.sh:/media.sh:ro" --entrypoint bash "$IMAGE" /media.sh
    touch "$WORK/media/.ready"
fi

DATA="$WORK/$SCENARIO"
CONTAINER="genres-section-e2e-$SCENARIO"
docker rm -f "$CONTAINER" > /dev/null 2>&1 || true
rm -rf "$DATA"
mkdir -p "$DATA/config/plugins/GenresSection_1.0.0.0" "$DATA/cache"
cp "$WORK/plugin/Jellyfin.Plugin.GenresSection.dll" "$DATA/config/plugins/GenresSection_1.0.0.0/"

if [ "$SCENARIO" != "vanilla" ]; then
    echo "==> Building File Transformation"
    build_third_party file-transformation https://github.com/IAmParadox27/jellyfin-plugin-file-transformation.git \
        src/Jellyfin.Plugin.FileTransformation/Jellyfin.Plugin.FileTransformation.csproj "${FT_SOURCE:-}"
    # Like their release packages: only the plugin assembly. Newtonsoft.Json and the Jellyfin assemblies are provided
    # by the server; a private copy per plugin would give each plugin its own JObject type and break their interop.
    mkdir -p "$DATA/config/plugins/FileTransformation"
    cp "$WORK/third-party/file-transformation/Jellyfin.Plugin.FileTransformation.dll" "$DATA/config/plugins/FileTransformation/"
fi

if [ "$SCENARIO" = "hss" ]; then
    echo "==> Building Home Screen Sections"
    build_third_party home-sections https://github.com/IAmParadox27/jellyfin-plugin-home-sections.git \
        src/Jellyfin.Plugin.HomeScreenSections/Jellyfin.Plugin.HomeScreenSections.csproj "${HSS_SOURCE:-}"
    mkdir -p "$DATA/config/plugins/HomeScreenSections"
    cp "$WORK/third-party/home-sections/Jellyfin.Plugin.HomeScreenSections.dll" "$DATA/config/plugins/HomeScreenSections/"
fi

echo "==> Starting $IMAGE ($SCENARIO)"
docker run -d --name "$CONTAINER" -p "$PORT:8096" \
    -v "$DATA/config:/config" -v "$DATA/cache:/cache" -v "$WORK/media:/media:ro" "$IMAGE" > /dev/null

cleanup() {
    docker logs "$CONTAINER" > "$DATA/jellyfin.log" 2>&1 || true
    if [ "${KEEP:-0}" != "1" ]; then
        docker rm -f "$CONTAINER" > /dev/null 2>&1 || true
    fi
}
trap cleanup EXIT

export JF_URL="http://localhost:$PORT"
export E2E_SCENARIO="$SCENARIO"
export E2E_OUTPUT="$DATA"
node "$E2E/jellyfin.js" setup
if [ "$SCENARIO" = "hss" ]; then
    # Home Screen Sections is disabled until configured: enable it and restart so that every plugin is initialised.
    node "$E2E/jellyfin.js" enable-hss
    docker restart "$CONTAINER" > /dev/null
    node "$E2E/jellyfin.js" wait
fi

echo "==> Running the end-to-end tests ($SCENARIO)"
node --test --test-concurrency=1 "$E2E/e2e.test.js"
