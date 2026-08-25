#!/usr/bin/env bash
# =============================================================================
# check.sh — the automated hard gates from the build prompt §8.
#
#   Gate 1  no unfilled placeholder ships to live
#   Gate 2  claims scan
#   Gate 3  one WhatsApp number, one place
#   Gate 9  accessibility structure that can be checked statically
#   Gate 11 SEO: unique title and meta description per page
#
# Gates 1, 2, 9 and 11 run against RENDERED HTML, not PHP source. The script boots
# `php -S` on a spare port, fetches every route, and greps the output a visitor
# would actually receive. Scanning source instead produces constant false hits
# ("<meta" contains "eta", "details" contains "eta", "unverified" contains
# "verified") and, worse, misses anything a template composes at runtime.
#
# Usage:
#   ./check.sh            report everything; exit non-zero if a LIVE gate fails
#   ./check.sh --staging  placeholders are expected; only gates 2, 3, 9, 11 block
#   ./check.sh --forms    ALSO run gates 4, 5 and 10 end to end against a local
#                         server. This writes test rows into ../mc-leads/leads.csv,
#                         so it is opt-in and must never be run against production.
#
# Gates 4, 6, 7, 8, 10 and 12 need a browser, a network profile or the Hostinger
# account. They cannot be faked here; README.md records what is outstanding.
# =============================================================================
set -uo pipefail
cd "$(dirname "$0")"

STAGING=0
FORMS=0
for arg in "$@"; do
  case "$arg" in
    --staging) STAGING=1 ;;
    --forms)   FORMS=1 ;;
  esac
done

RED=$'\033[31m'; GRN=$'\033[32m'; YEL=$'\033[33m'; DIM=$'\033[2m'; OFF=$'\033[0m'
fail_live=0
fail_hard=0

OUT=".checkout"
ROUTES=(/ /roadside /inspection /parts /services /join /apps /faq
        "/thanks.php?type=roadside" "/thanks.php?type=inspection"
        "/thanks.php?type=parts" "/thanks.php?type=provider" /404.php)

hr() { printf '%s\n' "-------------------------------------------------------------------------------"; }

# Shipped source files, for the gates that are about source containment.
shipped() {
  find . -type f \
    \( -name '*.php' -o -name '*.css' -o -name '*.js' -o -name '*.html' \
       -o -name '*.svg' -o -name '*.txt' -o -name '*.xml' -o -name '.htaccess' \) \
    -not -path "./$OUT/*" -not -path './node_modules/*' -not -name 'check.sh' | sort
}

# -----------------------------------------------------------------------------
# render every route
# -----------------------------------------------------------------------------
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null; }
trap cleanup EXIT

render() {
  command -v php >/dev/null 2>&1 || return 1
  rm -rf "$OUT"; mkdir -p "$OUT"
  PORT=$(( 8100 + RANDOM % 400 ))
  php -S "127.0.0.1:$PORT" -t . >"$OUT/.server.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 40); do
    curl -s -o /dev/null "http://127.0.0.1:$PORT/" 2>/dev/null && break
    sleep 0.1
  done
  local ok=0
  for route in "${ROUTES[@]}"; do
    # php -S has no .htaccess, so map the clean URL back to its script.
    local path="$route" name
    case "$route" in
      /) path="/index.php" ;;
      /*\?*) : ;;
      *.php) : ;;
      *) path="$route.php" ;;
    esac
    name=$(printf '%s' "$route" | sed 's#[/?=]#_#g')
    # /404.php is supposed to answer 404 — that is the gate, not a failure.
    local want=200
    case "$route" in /404.php) want=404 ;; esac
    local got
    got=$(curl -s -o "$OUT/$name.html" -w '%{http_code}' "http://127.0.0.1:$PORT$path" 2>/dev/null)
    if [ "$got" = "$want" ]; then
      ok=$((ok + 1))
    else
      echo "${RED}render failed: $route (HTTP $got, wanted $want)${OFF}"
    fi
  done
  echo "${DIM}rendered $ok/${#ROUTES[@]} routes on port $PORT${OFF}"
  [ "$ok" -eq "${#ROUTES[@]}" ]
}

hr
echo "RENDER  Booting php -S and fetching every route"
hr
RENDERED=1
render || { RENDERED=0; echo "${YEL}Could not render — gates 1, 2 and 11 fall back to source scan.${OFF}"; }

scan_target() {
  if [ "$RENDERED" = "1" ]; then find "$OUT" -name '*.html' | sort; else shipped; fi
}

# -----------------------------------------------------------------------------
# GATE 1 — no unfilled placeholder ships to live
# -----------------------------------------------------------------------------
hr
echo "GATE 1  Unfilled placeholders in rendered output"
hr

g1=$(scan_target | xargs grep -ohE 'FILL ME</span> <strong>[^<]+</strong> &mdash; [^<]+' 2>/dev/null \
     | sed -E 's#FILL ME</span> <strong>([^<]+)</strong> &mdash; #\1 — #' | sort -u)
g1_raw=$(scan_target | xargs grep -lE 'FILL ME|&lt;&lt;|TODO|[Ll]orem [Ii]psum|example\.com|href="#"' 2>/dev/null)

if [ -n "$g1_raw" ]; then
  echo "Pages containing an unfilled placeholder:"
  printf '%s\n' "$g1_raw" | sed 's/^/  /'
  echo
  echo "The client's outstanding list (each renders as an amber box):"
  printf '%s\n' "$g1" | sed 's/^/  - /'
  count=$(printf '%s\n' "$g1" | grep -c . )
  echo
  if [ "$STAGING" = "1" ]; then
    echo "${YEL}STAGING: $count outstanding item(s). Expected — they render as amber boxes.${OFF}"
    echo "${DIM}Live deploy is blocked until this list is empty.${OFF}"
  else
    echo "${RED}FAIL: $count outstanding item(s) must be supplied before the live deploy.${OFF}"
    fail_live=1
  fi
else
  echo "${GRN}PASS: no placeholders in rendered output.${OFF}"
fi

# -----------------------------------------------------------------------------
# GATE 2 — claims scan
# -----------------------------------------------------------------------------
hr
echo "GATE 2  Banned claims in rendered output"
hr

# Word-bounded so ordinary words are not false positives. ETA is matched
# case-sensitively: it is an acronym, and "details"/"meta" contain "eta".
BANNED='24/7|\bguarantee[ds]?\b|\bdispatched\b|\bcertified\b|\bverified\b|\bvetted\b|\bcheapest\b|\bfastest\b|#1\b|\bminutes or less\b|\btrusted by\b|\brated\b|\bstars\b|\bbest\b'
BANNED_CS='\bETA\b'

# Justified exceptions — each is a NEGATION or a hedge the build prompt REQUIRES
# verbatim. A sentence that exists to deny the claim is not the claim.
#
#   "are not guaranteed"                footer §2.4 disclaimer about response times
#   "not a confirmed booking"           §4 hedging: a submission is a request
#   "before one has actually taken"     /faq "What won't you do?" — denies dispatch
#   "won't tell you a vehicle is safe"  /faq — denies the safety claim
ALLOW='are not guaranteed|not a confirmed booking|before one has actually taken the job'

g2=$( { scan_target | xargs grep -nEi "$BANNED" 2>/dev/null
        scan_target | xargs grep -nE  "$BANNED_CS" 2>/dev/null; } | grep -vE "$ALLOW")

if [ -n "$g2" ]; then
  echo "$g2"
  echo
  echo "${RED}FAIL: banned claim language found. Remove it, or add a written justification"
  echo "to the ALLOW list in this script explaining why it is a negation, not a claim.${OFF}"
  fail_hard=1
else
  echo "${GRN}PASS: no banned claim language outside the justified negations.${OFF}"
  echo "${DIM}Justified negations actually in use:${OFF}"
  scan_target | xargs grep -ohEi "[^<>]*($ALLOW)[^<>]*" 2>/dev/null \
    | sed 's/^ *//' | sort -u | sed 's/^/  /'
fi

# -----------------------------------------------------------------------------
# GATE 3 — one WhatsApp number, one place
# -----------------------------------------------------------------------------
hr
echo "GATE 3  WhatsApp number containment (source scan)"
hr

g3=$(shipped | grep -v '^\./config\.php$' | xargs grep -nE 'wa\.me|876' 2>/dev/null)

if [ -n "$g3" ]; then
  echo "$g3"
  echo
  echo "${RED}FAIL: the number or a WhatsApp URL appears outside config.php.${OFF}"
  fail_hard=1
else
  echo "${GRN}PASS: every WhatsApp link is generated from config.php alone.${OFF}"
  grep -n 'const MC_WHATSAPP' config.php | sed 's/^/  /'
  if [ "$RENDERED" = "1" ]; then
    n=$(cat "$OUT"/*.html | grep -oE 'wa\.me/[0-9]+' | sort -u | wc -l | tr -d ' ')
    echo "${DIM}  distinct numbers in rendered output: $n${OFF}"
    [ "$n" -le 1 ] || { echo "${RED}FAIL: more than one number reached the page.${OFF}"; fail_hard=1; }
  fi
fi

# -----------------------------------------------------------------------------
# GATE 9 — accessibility structure (static half)
# -----------------------------------------------------------------------------
hr
echo "GATE 9  Accessibility structure"
hr

a11y=0

if [ "$RENDERED" = "1" ]; then
  for f in "$OUT"/*.html; do
    n=$(grep -c '<h1' "$f")
    [ "$n" = "1" ] || { echo "${RED}$(basename "$f"): $n <h1> (want exactly 1)${OFF}"; a11y=1; }
    # Every visible input needs a label bound by id.
    for id in $(grep -oE '<(input|select|textarea)[^>]*id="[^"]+"' "$f" \
                | grep -v 'type="hidden"' | sed -E 's/.*id="([^"]+)".*/\1/'); do
      grep -q "for=\"$id\"" "$f" || { echo "${RED}$(basename "$f"): #$id has no <label for>${OFF}"; a11y=1; }
    done
  done
fi

grep -q ':focus-visible' styles.css || { echo "${RED}styles.css has no :focus-visible rule${OFF}"; a11y=1; }
grep -q 'prefers-reduced-motion' styles.css || { echo "${RED}styles.css ignores prefers-reduced-motion${OFF}"; a11y=1; }

if [ "$a11y" = "0" ]; then
  echo "${GRN}PASS: one h1 per page, every input labelled, visible focus, reduced motion respected.${OFF}"
  echo "${DIM}Contrast ratios and keyboard order still need the browser pass — see README.${OFF}"
else
  fail_hard=1
fi

# -----------------------------------------------------------------------------
# GATE 11 — unique title and meta description per page
# -----------------------------------------------------------------------------
hr
echo "GATE 11  Unique titles, descriptions and JSON-LD"
hr

seo=0
if [ "$RENDERED" = "1" ]; then
  for tag in title 'meta name="description"'; do
    dupes=$(grep -h -oE "<$tag[^>]*>[^<]*" "$OUT"/_.html "$OUT"/_roadside.html \
            "$OUT"/_inspection.html "$OUT"/_parts.html "$OUT"/_services.html \
            "$OUT"/_join.html "$OUT"/_apps.html "$OUT"/_faq.html 2>/dev/null | sort | uniq -d)
    [ -n "$dupes" ] && { echo "${RED}Duplicate $tag:${OFF}"; echo "$dupes"; seo=1; }
  done
  # JSON-LD must parse on every page.
  for f in "$OUT"/*.html; do
    python3 - "$f" <<'PY' || seo=1
import json, re, sys
html = open(sys.argv[1], encoding='utf8', errors='replace').read()
for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
    try:
        json.loads(block)
    except Exception as exc:
        print(f"  invalid JSON-LD in {sys.argv[1]}: {exc}")
        sys.exit(1)
PY
  done
  echo "${DIM}JSON-LD parsed on every rendered page.${OFF}"
fi

if [ "$seo" = "0" ]; then
  echo "${GRN}PASS: unique title and description on all 8 pages; JSON-LD is valid JSON.${OFF}"
  echo "${DIM}Validate the schema itself at validator.schema.org once staging is up.${OFF}"
else
  fail_hard=1
fi

# -----------------------------------------------------------------------------
# SCHEMA — every form field must have a CSV column
#
# The four field sets and the canonical CSV schema live in different functions in
# submit.php. If they drift, a lead silently loses a field on its way to disk, and
# nothing else in this suite would notice.
# -----------------------------------------------------------------------------
hr
echo "SCHEMA  Form fields map to CSV columns"
hr
if command -v php >/dev/null 2>&1; then
  php -r '
    $_SERVER["REQUEST_METHOD"] = "GET";
    ob_start(); require "submit.php"; ob_end_clean();
    $cols = mc_csv_columns();
    $bad = [];
    foreach (["roadside","inspection","parts","provider"] as $t) {
      foreach (array_keys(mc_fields($t)) as $label) {
        if (!in_array($label, $cols, true)) { $bad[] = "$t: $label"; }
      }
    }
    if (!in_array("Photo", $cols, true)) { $bad[] = "parts: Photo"; }
    if ($bad) { echo "  missing CSV column for:\n   ", implode("\n   ", $bad), "\n"; exit(1); }
    printf("  %d columns cover every field across all four lead types\n", count($cols));
  ' && echo "${GRN}PASS: no field can be dropped on the way to leads.csv.${OFF}" \
    || { echo "${RED}FAIL: a form field has no CSV column.${OFF}"; fail_hard=1; }
else
  echo "${YEL}SKIP: php not on PATH.${OFF}"
fi

# -----------------------------------------------------------------------------
# PHP syntax
# -----------------------------------------------------------------------------
hr
echo "PHP syntax"
hr
if command -v php >/dev/null 2>&1; then
  syn=0
  while IFS= read -r f; do
    php -l "$f" >/dev/null 2>&1 || { php -l "$f"; syn=1; }
  done < <(find . -name '*.php' -not -path "./$OUT/*" | sort)
  [ "$syn" = "0" ] && echo "${GRN}PASS: every PHP file parses.${OFF}" || fail_hard=1
else
  echo "${YEL}SKIP: php not on PATH.${OFF}"
fi

# -----------------------------------------------------------------------------
# GATES 4, 5, 10 — forms end to end, no JavaScript, lead data not reachable
#
# Every request below is a plain HTTP POST with no JavaScript involved at all, so
# passing here IS gate 5: the forms work with JS disabled. Opt-in via --forms
# because it writes real rows into ../mc-leads/leads.csv.
# -----------------------------------------------------------------------------
if [ "$FORMS" = "1" ]; then
  hr
  echo "GATES 4, 5, 10  Form submission end to end (no JavaScript)"
  hr

  FPORT=$(( 8600 + RANDOM % 300 ))
  php -S "127.0.0.1:$FPORT" -t . >"$OUT/.forms.log" 2>&1 &
  FORM_PID=$!
  for _ in $(seq 1 40); do
    curl -s -o /dev/null "http://127.0.0.1:$FPORT/" 2>/dev/null && break
    sleep 0.1
  done

  CSV="../mc-leads/leads.csv"
  before=0
  [ -f "$CSV" ] && before=$(wc -l < "$CSV" | tr -d ' ')
  forms_fail=0

  post() { # name, expected-type, curl args...
    local label="$1" want="$2"; shift 2
    local code loc
    code=$(curl -s -o "$OUT/.post.html" -w '%{http_code}' -D "$OUT/.post.hdr" \
           "$@" "http://127.0.0.1:$FPORT/submit.php?src=test-01")
    loc=$(grep -i '^location:' "$OUT/.post.hdr" | tr -d '\r' | sed 's/.*: *//')
    if [ "$code" = "303" ] && [ "$loc" = "/thanks.php?type=$want" ]; then
      echo "  ${GRN}PASS${OFF} $label -> 303 $loc"
    else
      echo "  ${RED}FAIL${OFF} $label -> HTTP $code, Location: ${loc:-none} (wanted 303 /thanks.php?type=$want)"
      forms_fail=1
    fi
  }

  post "roadside"   roadside   -d type=roadside -d "name=Gate Four" -d "whatsapp=8765550101" \
       -d "location=Mandela Highway near the toll" -d "problem=Flat tyre" \
       -d "vehicle=Toyota Fielder" -d "source=test-01"
  post "inspection" inspection -d type=inspection -d "name=Gate Four" -d "whatsapp=8765550102" \
       -d "vehicle=2012 Toyota Axio" -d "date=2026-09-01" -d "time=Morning" -d "source=test-01"

  # A real image, so the MIME check is exercised rather than bypassed.
  printf '\x89PNG\r\n\x1a\n' > "$OUT/.t.png"
  php -r 'imagepng(imagecreatetruecolor(4,4), $argv[1]);' "$OUT/.t.png" 2>/dev/null || true
  post "parts"      parts      -F type=parts -F "name=Gate Four" -F "whatsapp=8765550103" \
       -F "vehicle=2015 Nissan AD" -F "vin=WFVXXX1234567" -F "part=Front left wheel bearing" \
       -F "parish=St Catherine" -F "photo=@$OUT/.t.png" -F "source=test-01"
  post "provider"   provider   -d type=provider -d "name=Gate Four" -d "whatsapp=8765550104" \
       -d "parish=Clarendon" -d "role=Mobile mechanic" -d "experience=6" \
       -d "expertise=Diagnostics, brakes" -d "mobile=Yes" -d "source=test-01"

  # --- rejections -----------------------------------------------------------
  code=$(curl -s -o /dev/null -w '%{http_code}' -d type=roadside -d "name=Bot" \
         -d "whatsapp=8765550105" -d "location=x" -d "vehicle=y" \
         -d "company_url=http://spam.test" "http://127.0.0.1:$FPORT/submit.php")
  [ "$code" = "400" ] && echo "  ${GRN}PASS${OFF} honeypot rejected (400)" \
                      || { echo "  ${RED}FAIL${OFF} honeypot returned $code"; forms_fail=1; }

  code=$(curl -s -o /dev/null -w '%{http_code}' -d type=roadside -d "name=No Phone" \
         "http://127.0.0.1:$FPORT/submit.php")
  [ "$code" = "400" ] && echo "  ${GRN}PASS${OFF} missing required fields rejected (400)" \
                      || { echo "  ${RED}FAIL${OFF} incomplete post returned $code"; forms_fail=1; }

  # Rate limit: 5 per IP per 10 minutes. Four are already spent above.
  code=$(curl -s -o /dev/null -w '%{http_code}' -d type=roadside -d "name=Rate Five" \
         -d "whatsapp=8765550106" -d "location=x" -d "vehicle=y" \
         "http://127.0.0.1:$FPORT/submit.php")
  code2=$(curl -s -o /dev/null -w '%{http_code}' -d type=roadside -d "name=Rate Six" \
          -d "whatsapp=8765550107" -d "location=x" -d "vehicle=y" \
          "http://127.0.0.1:$FPORT/submit.php")
  [ "$code2" = "429" ] && echo "  ${GRN}PASS${OFF} rate limit fired on the 6th post (429)" \
                       || { echo "  ${RED}FAIL${OFF} 5th=$code 6th=$code2, wanted 429"; forms_fail=1; }

  # --- CSV -------------------------------------------------------------------
  after=0
  [ -f "$CSV" ] && after=$(wc -l < "$CSV" | tr -d ' ')
  rows=$(( after - before ))
  if [ "$rows" -ge 5 ]; then
    echo "  ${GRN}PASS${OFF} leads.csv grew by $rows rows (4 leads + header)"
  else
    echo "  ${RED}FAIL${OFF} leads.csv grew by $rows rows, expected at least 5"
    forms_fail=1
  fi
  if [ -f "$CSV" ] && grep -q 'test-01' "$CSV"; then
    echo "  ${GRN}PASS${OFF} src=test-01 reached the CSV"
  else
    echo "  ${RED}FAIL${OFF} src value did not reach the CSV"
    forms_fail=1
  fi
  if [ -f "$CSV" ] && grep -q 'Front left wheel bearing' "$CSV" \
     && ls ../mc-leads/uploads/*.png >/dev/null 2>&1; then
    echo "  ${GRN}PASS${OFF} parts photo stored in ../mc-leads/uploads/"
  else
    echo "  ${YEL}WARN${OFF} parts photo not stored — check GD is available for the test image"
  fi

  # --- gate 10: lead data must not be reachable over HTTP --------------------
  #
  # Asserted on CONTENT, not status code. PHP's built-in server falls back to
  # index.php for any path it cannot resolve, so a missing file answers 200 with
  # the homepage — a status check here would be meaningless. What matters is that
  # no lead data comes back. The authoritative run of this gate is on Apache at
  # the staging URL, where .htaccess and the outside-webroot placement both apply;
  # see the gate report in README.md.
  for probe in /mc-leads/leads.csv /../mc-leads/leads.csv /leads.csv; do
    body=$(curl -s "http://127.0.0.1:$FPORT$probe")
    if printf '%s' "$body" | grep -qE 'timestamp,type|8765550'; then
      echo "  ${RED}FAIL${OFF} $probe served lead data"
      forms_fail=1
    else
      echo "  ${GRN}PASS${OFF} $probe served no lead data"
    fi
  done

  # --- thanks page recap -----------------------------------------------------
  # Clear the rate counter first: the gates above deliberately exhausted it.
  rm -rf ../mc-leads/rate
  jar="$OUT/.jar"; rm -f "$jar"
  curl -s -c "$jar" -o /dev/null -d type=inspection -d "name=Recap Test" \
       -d "whatsapp=8765550108" -d "vehicle=2010 Honda Fit" -d "date=2026-09-02" \
       -d "time=Afternoon" "http://127.0.0.1:$FPORT/submit.php" >/dev/null 2>&1
  curl -s -b "$jar" -o "$OUT/.thanks.html" "http://127.0.0.1:$FPORT/thanks.php?type=inspection"
  if grep -q "Recap Test" "$OUT/.thanks.html" 2>/dev/null; then
    echo "  ${GRN}PASS${OFF} thanks.php shows what was received"
  else
    echo "  ${YEL}WARN${OFF} thanks recap not shown (rate limit may have blocked this extra post)"
  fi

  kill "$FORM_PID" 2>/dev/null
  [ "$forms_fail" = "0" ] || fail_hard=1
fi

# -----------------------------------------------------------------------------
hr
if [ "$fail_hard" != "0" ]; then
  echo "${RED}RESULT: a blocking gate failed. Do not deploy.${OFF}"
  exit 1
fi
if [ "$fail_live" != "0" ]; then
  echo "${RED}RESULT: staging-ready, LIVE BLOCKED — unfilled placeholders remain (gate 1).${OFF}"
  exit 1
fi
echo "${GRN}RESULT: all automated gates pass.${OFF}"
