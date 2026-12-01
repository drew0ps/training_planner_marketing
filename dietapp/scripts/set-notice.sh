#!/bin/sh
# Puts the "in review" notice on top of DietApp Pro's page while a new version waits in App
# Review, and takes it off the day the version is out: the site's own script
# (../../scripts/set-notice.sh), pointed at this folder, so both pages say it in the same words.
# It rewrites what stands between the two "notice" comments under <body> in index.html.
#
# Usage: scripts/set-notice.sh <version in review> <version on the App Store> [what arrives with it]
#        scripts/set-notice.sh --clear
#
# For example:
#   scripts/set-notice.sh 2.0.16 2.0.12 "a new Today, amounts on a dial and the Apple Watch app in four pages"
set -eu

page="$(cd "$(dirname "$0")/.." && pwd)"

if [ "${1:-}" = "" ]; then
  sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi
NOTICE_SITE="$page" exec "$page/../scripts/set-notice.sh" "$@"
