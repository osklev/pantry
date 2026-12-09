#!/usr/bin/env bash
# Builds the public demo as one folder that can be dropped into another site, e.g. portfolio/site/pantry-app/.
# Usage: scripts/build-demo.sh <output folder>
# Layout: the app's public/ files at the root, src/ beside api/, a demo config, and a .htaccess that keeps code and data private.
set -euo pipefail
out="${1:?Usage: scripts/build-demo.sh <output folder>}"
here="$(cd "$(dirname "$0")/.." && pwd)"
case "$out" in ""|"/"|".") echo "Unsafe output folder: '$out'" >&2; exit 1;; esac

rm -rf "$out"
mkdir -p "$out"
cp -R "$here/public/." "$out/"
cp -R "$here/src" "$out/src"
printf '<?php\nreturn [%s];\n' "'demo' => true" > "$out/config.php"
printf 'Require all denied\n' > "$out/src/.htaccess"
mkdir -p "$out/data"
printf 'Require all denied\n' > "$out/data/.htaccess"

# Demo-specific rules: same hardening as the app, plus keep src/, data/ and config.php unreachable.
python3 - "$out/.htaccess" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
# HSTS would apply to the whole host, including the portfolio, so the demo leaves it to the main site.
s = "".join(l for l in s.splitlines(True) if "Strict-Transport-Security" not in l)
s = s.replace("  RewriteRule ^api(/.*)?$ api/index.php [L,QSA]",
"  RewriteRule ^(src|data)(/|$) - [F]\n  RewriteRule ^config\\.php$ - [F]\n  RewriteRule ^api(/.*)?$ api/index.php [L,QSA]")
open(p, 'w').write(s)
PY

# Visitor counting (Umami, same website as the portfolio): allow its script and endpoint, add the tags to index.html.
cp "$here/scripts/demo-analytics.js" "$out/demo-analytics.js"
python3 - "$out" <<'PY'
import sys
out = sys.argv[1]
ID = "3ad71f61-e13d-4ab7-98f5-3ea4bf7c93ed"  # not a secret: it is in every page's source on oskarlevinson.co
p = out + "/.htaccess"
s = open(p).read()
s = s.replace("script-src 'self';", "script-src 'self' https://cloud.umami.is;").replace(
    "connect-src 'self';", "connect-src 'self' https://cloud.umami.is https://api-gateway.umami.dev;")
assert "cloud.umami.is" in s and "api-gateway.umami.dev" in s
open(p, "w").write(s)
p = out + "/index.html"
s = open(p).read()
tags = ('<script src="demo-analytics.js"></script>\n'
        '<script defer src="https://cloud.umami.is/script.js" data-website-id="' + ID + '"'
        ' data-domains="oskarlevinson.co,www.oskarlevinson.co" data-before-send="umamiGate" data-do-not-track="true"></script>\n')
assert "</head>" in s
open(p, "w").write(s.replace("</head>", tags + "</head>", 1))
PY
grep -q "RewriteRule ^(src|data)" "$out/.htaccess" || { echo "Could not patch .htaccess" >&2; exit 1; }
echo "Demo built in $out"
