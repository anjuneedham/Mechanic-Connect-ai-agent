#!/usr/bin/env bash
# =============================================================================
# build-static.sh — pre-render the PHP site to static HTML for Netlify.
#
# Netlify does not run PHP. This renders every route through a local PHP server,
# writes plain .html, and swaps the four lead forms over to Netlify Forms so
# submissions still reach somewhere real.
#
# Hostinger remains the primary target and keeps the full PHP build (leads.csv,
# mail(), rate limiting). This output is the static equivalent for Netlify.
# =============================================================================
set -euo pipefail
cd "$(dirname "$0")"

OUT="_site"
rm -rf "$OUT"; mkdir -p "$OUT"

PORT=$(( 8700 + RANDOM % 200 ))
php -S "127.0.0.1:$PORT" -t . >/dev/null 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null' EXIT
for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.1; done

fetch() { curl -s "http://127.0.0.1:$PORT/$1" -o "$OUT/$2"; echo "  $2"; }

echo "rendering:"
for p in index roadside inspection parts services join apps faq; do fetch "$p.php" "$p.html"; done
for t in roadside inspection parts provider; do fetch "thanks.php?type=$t" "thanks-$t.html"; done
fetch "404.php" "404.html"

cp styles.css app.js robots.txt sitemap.xml "$OUT/"
cp -r assets "$OUT/"

python3 rewrite-static.py "$OUT"
echo "done -> $OUT"
