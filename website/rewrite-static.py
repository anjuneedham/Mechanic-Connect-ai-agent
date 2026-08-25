"""
rewrite-static.py — turn the rendered PHP output into Netlify-ready static HTML.

Two jobs:
  1. Point every internal .php link at its static counterpart.
  2. Convert the four lead forms to Netlify Forms. Netlify detects a form at
     deploy time from the static HTML: it needs a name, data-netlify, and a
     hidden form-name input. The action becomes the matching thanks page, which
     Netlify redirects to on success.

The honeypot stays: Netlify recognises data-netlify-honeypot and drops matches
before they ever reach the submissions inbox.
"""
import re, sys, pathlib

out = pathlib.Path(sys.argv[1])
TYPES = {"roadside": "roadside", "inspection": "inspection",
         "parts": "parts", "provider": "provider"}

for f in sorted(out.glob("*.html")):
    s = f.read_text(encoding="utf8")

    # --- internal links: /x.php -> /x, thanks.php?type=y -> /thanks-y ---------
    s = re.sub(r'href="/thanks\.php\?type=([a-z]+)"', r'href="/thanks-\1"', s)
    s = re.sub(r'href="/([a-z0-9-]+)\.php"', r'href="/\1"', s)
    s = re.sub(r'href="/([a-z0-9-]+)\.php\?', r'href="/\1?', s)

    # --- forms -> Netlify Forms ----------------------------------------------
    m = re.search(r'<input type="hidden" name="type" value="([a-z]+)"', s)
    if m:
        t = m.group(1)
        s = s.replace(
            '<form class="lead" id="lead-%s" action="/submit.php" method="post"' % t,
            '<form class="lead" id="lead-%s" name="mc-%s" action="/thanks-%s" method="post"'
            ' data-netlify="true" data-netlify-honeypot="company_url"' % (t, t, t),
        )
        # Netlify requires the form name echoed in a hidden field.
        s = s.replace(
            '<input type="hidden" name="type" value="%s">' % t,
            '<input type="hidden" name="form-name" value="mc-%s">\n'
            '        <input type="hidden" name="type" value="%s">' % (t, t),
        )

    f.write_text(s, encoding="utf8")
    print("  rewrote", f.name)

# Netlify Forms needs each form present in the deployed HTML at build time;
# they already are, one per conversion page.
