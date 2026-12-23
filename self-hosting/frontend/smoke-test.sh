#!/bin/sh
# Starts the frontend image and checks what search engines see: every sitemap
# URL answers 200 with a canonical pointing at itself, the app shell is marked
# noindex, and unknown URLs answer 404. Every sitemap URL also needs a lastmod,
# so run packages/landing/scripts/lastmod.mjs before building the image.
# Usage: smoke-test.sh <image>
set -eu

IMAGE="$1"
PORT="${PORT:-8089}"
BASE="http://localhost:$PORT"

cid=$(docker run -d -p "$PORT:80" "$IMAGE")
trap 'docker rm -f "$cid" >/dev/null' EXIT

i=0
until curl -fs -o /dev/null "$BASE/version.json"; do
  i=$((i + 1))
  [ "$i" -lt 30 ] || { echo "container did not start" >&2; docker logs "$cid" >&2; exit 1; }
  sleep 1
done

locs() { curl -fsS "$BASE$1" | grep -o '<loc>[^<]*</loc>' | sed -e 's/<[^>]*>//g'; }
path_of() { printf '%s' "$1" | sed -e 's|^https\{0,1\}://[^/]*||'; }

fail=0
checked=0
for map in $(locs /sitemap-index.xml); do
  for url in $(locs "$(path_of "$map")"); do
    checked=$((checked + 1))
    # The sitemap lists the homepage without the slash its canonical carries.
    [ -n "$(path_of "$url")" ] || url="$url/"
    body=$(curl -sS -w '\n%{http_code}' "$BASE$(path_of "$url")")
    status=$(printf '%s' "$body" | tail -n 1)
    case "$status:$body" in
      200:*"<link rel=\"canonical\" href=\"$url\""*) echo "ok   $url" ;;
      200:*) echo "FAIL $url: canonical does not point at itself"; fail=1 ;;
      *) echo "FAIL $url: HTTP $status"; fail=1 ;;
    esac
  done
done
[ "$checked" -gt 0 ] || { echo "FAIL sitemap lists no URLs"; fail=1; }

dated=$(curl -fsS "$BASE/sitemap-0.xml" | grep -o '</loc><lastmod>' | wc -l)
[ "$dated" -eq "$checked" ] || { echo "FAIL sitemap: $dated of $checked URLs have a lastmod"; fail=1; }
curl -fsS "$BASE/sitemap-index.xml" | grep -q '<lastmod>' || { echo "FAIL sitemap index has no lastmod"; fail=1; }

key=09c6a904e54641ba8db24b3c2fa6f74a
[ "$(curl -sS "$BASE/$key.txt")" = "$key" ] || { echo "FAIL /$key.txt: IndexNow key is not served"; fail=1; }

robots_tag() { curl -sS -o /dev/null -D - "$BASE$1" | tr -d '\r' | grep -i '^x-robots-tag:' || true; }
[ -n "$(robots_tag /dashboard)" ] || { echo "FAIL /dashboard: app shell is not noindex"; fail=1; }
[ -z "$(robots_tag /sign-in)" ] || { echo "FAIL /sign-in: must stay indexable"; fail=1; }
case "$(curl -sS -w '\n%{http_code}' "$BASE/demo")" in
  *'<meta name="robots" content="noindex'*200) ;;
  *) echo "FAIL /demo: not the noindex landing page"; fail=1 ;;
esac

expect_status() {
  got=$(curl -sS -o /dev/null -w '%{http_code}' "$BASE$2")
  [ "$got" = "$1" ] || { echo "FAIL $2: HTTP $got, expected $1"; fail=1; }
}
for path in /some-nonsense /dashboardx /nope.txt /assets/ /guides/nonsense /uk/nonsense; do
  expect_status 404 "$path"
done
for path in /dashboard /settings/categories /oauth/authorize /reset-password /llms.txt; do
  expect_status 200 "$path"
done
[ -n "$(robots_tag /some-nonsense)" ] || { echo "FAIL /some-nonsense: 404 page is not noindex"; fail=1; }

# The push service worker must be revalidated on every check, or a fixed worker never reaches users.
sw_headers=$(curl -sS -o /dev/null -D - -w 'status:%{http_code}\n' "$BASE/sw.js" | tr -d '\r')
case "$sw_headers" in *'status:200'*) ;; *) echo "FAIL /sw.js: not HTTP 200"; fail=1 ;; esac
printf '%s\n' "$sw_headers" | grep -iq '^cache-control:.*no-cache' || { echo "FAIL /sw.js: Cache-Control is not no-cache"; fail=1; }
printf '%s\n' "$sw_headers" | grep -iq '^content-type:.*javascript' || { echo "FAIL /sw.js: not a JavaScript content type"; fail=1; }

exit "$fail"
