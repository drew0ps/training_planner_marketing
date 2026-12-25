#!/bin/sh
# Refreshes the site's clips from the app repository.
#
# The clips are the ones make -C Branding clips films there (Branding/Clips/Web: the app
# in use on the iPhone, 720 px wide H.264 without sound, one per moment). Each is copied
# to clips/ with a still beside it, its first frame as a JPEG, which the page shows until
# the clip plays. Needs ffmpeg for the stills (brew install ffmpeg).
#
# The page names its clips itself (the data-clip attributes in index.html), with a line
# about each: a clip the page names and the app no longer films is reported at the end.
#
# The clip of the medals is filmed and not copied: the site doesn't show the medals (the
# owner's word of December 25, 2026).
#
# Usage: scripts/update-clips.sh [path to the app repository]
set -eu

site="$(cd "$(dirname "$0")/.." && pwd)"
app="${1:-$site/../Training Planner}"
filmed="$app/Branding/Clips/Web"

if ! ls "$filmed"/*.mp4 > /dev/null 2>&1; then
  echo "No clips at $filmed: run make -C Branding clips in the app repository first" >&2
  exit 1
fi
command -v ffmpeg > /dev/null || { echo "ffmpeg is needed: brew install ffmpeg" >&2; exit 1; }

# Filmed, and left out of the site
left_out="medals"

mkdir -p "$site/clips"
rm -f "$site/clips"/*.mp4 "$site/clips"/*.jpg
for source in "$filmed"/*.mp4; do
  name="$(basename "$source" .mp4)"
  case " $left_out " in *" $name "*) continue ;; esac
  cp "$source" "$site/clips/$name.mp4"
  ffmpeg -y -v error -i "$source" -frames:v 1 -q:v 4 "$site/clips/$name.jpg"
done

# The same clips for visitors in the United States, in pounds and inches (Branding/capture-clips.sh
# --us films them to Branding/Clips/US/Web). The home page plays them by the visitor's time zone.
american="$app/Branding/Clips/US/Web"
if ls "$american"/*.mp4 > /dev/null 2>&1; then
  mkdir -p "$site/clips/us"
  rm -f "$site/clips/us"/*.mp4 "$site/clips/us"/*.jpg
  for source in "$american"/*.mp4; do
    name="$(basename "$source" .mp4)"
    case " $left_out " in *" $name "*) continue ;; esac
    cp "$source" "$site/clips/us/$name.mp4"
    ffmpeg -y -v error -i "$source" -frames:v 1 -q:v 4 "$site/clips/us/$name.jpg"
  done
fi

ls -la "$site/clips"

missing=0
for name in $(grep -o 'data-clip="[^"]*"' "$site/index.html" | sed 's/.*="\(.*\)"/\1/' | sort -u); do
  if [ ! -f "$site/clips/$name.mp4" ]; then
    echo "index.html shows the clip \"$name\", which wasn't filmed" >&2
    missing=1
  fi
  if [ -d "$site/clips/us" ] && [ ! -f "$site/clips/us/$name.mp4" ]; then
    echo "index.html shows the clip \"$name\", which wasn't filmed in pounds" >&2
    missing=1
  fi
done
exit "$missing"
