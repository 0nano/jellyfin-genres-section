#!/bin/bash
# Generates a small test library (runs inside the Jellyfin container, which ships ffmpeg).
# Genres are written in NFO files with English/French/TMDb-TV variants to exercise the genre patterns.
set -euo pipefail
FFMPEG=/usr/lib/jellyfin-ffmpeg/ffmpeg
ROOT=/media
COLORS=(0x8e2de2 0xe52d27 0x11998e 0xf7971e 0x2193b0 0xcc2b5e 0x42275a 0x56ab2f 0x614385 0xee0979 0x1d976c)
i=0

image() { # $1 path, $2 size, $3 color
    "$FFMPEG" -loglevel error -y -f lavfi -i "color=c=$3:s=$2" -frames:v 1 "$1"
}

# 4:3 image with a red band at the top and a blue band at the bottom. In a 16:9 card, an image covering the card is
# cropped at the top and bottom: both bands are only visible when the image is shown whole.
image_4_3() { # $1 path, $2 color
    "$FFMPEG" -loglevel error -y -f lavfi -i "color=c=$2:s=960x720" \
        -vf "drawbox=x=0:y=0:w=960:h=60:color=red:t=fill,drawbox=x=0:y=660:w=960:h=60:color=blue:t=fill" -frames:v 1 "$1"
}

video() { # $1 path, $2 color
    "$FFMPEG" -loglevel error -y -f lavfi -i "color=c=$2:s=320x180:d=1" -c:v libx264 -pix_fmt yuv420p "$1"
}

genres_xml() {
    local IFS='|'
    for g in $1; do echo "  <genre>${g//&/&amp;}</genre>"; done
}

movie() { # $1 title, $2 year, $3 genres (| separated), $4 "4:3" for a 4:3 backdrop
    local dir="$ROOT/movies/$1 ($2)"
    local color=${COLORS[$((i % ${#COLORS[@]}))]}; i=$((i + 1))
    mkdir -p "$dir"
    video "$dir/$1 ($2).mkv" "$color"
    if [ "${4:-}" = "4:3" ]; then
        image_4_3 "$dir/fanart.jpg" "$color"
    else
        image "$dir/fanart.jpg" 1280x720 "$color"
    fi
    image "$dir/poster.jpg" 400x600 "$color"
    { echo "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>"; echo "<movie>"; echo "  <title>$1</title>"; echo "  <year>$2</year>"; echo "  <rating>7.$i</rating>"; genres_xml "$3"; echo "</movie>"; } > "$dir/movie.nfo"
}

series() { # $1 title, $2 year, $3 genres (| separated)
    local dir="$ROOT/shows/$1 ($2)"
    local color=${COLORS[$((i % ${#COLORS[@]}))]}; i=$((i + 1))
    mkdir -p "$dir/Season 01"
    video "$dir/Season 01/$1 S01E01.mkv" "$color"
    image "$dir/fanart.jpg" 1280x720 "$color"
    image "$dir/poster.jpg" 400x600 "$color"
    { echo "<?xml version=\"1.0\" encoding=\"utf-8\" standalone=\"yes\"?>"; echo "<tvshow>"; echo "  <title>$1</title>"; echo "  <year>$2</year>"; echo "  <premiered>$2-01-01</premiered>"; genres_xml "$3"; echo "</tvshow>"; } > "$dir/tvshow.nfo"
}

rm -rf "$ROOT/movies" "$ROOT/shows"
movie "Alien" 1979 "Horror|Science Fiction"
movie "The Thing" 1982 "Horreur|Science-Fiction"
movie "Halloween" 1978 "Épouvante-horreur"
movie "Die Hard" 1988 "Action|Thriller"
movie "Superbad" 2007 "Comedy"
movie "Amélie" 2001 "Comédie|Romance"
movie "Unforgiven" 1992 "Western|Drama" "4:3"
series "The Expanse" 2015 "Sci-Fi & Fantasy|Drama"
series "Stranger Things" 2016 "Sci-Fi & Fantasy|Horror|Mystery"
series "Friends" 1994 "Comédie"
series "Band of Brothers" 2001 "War & Politics|Drame"
chmod -R a+rwX "$ROOT"
echo "media ready"
