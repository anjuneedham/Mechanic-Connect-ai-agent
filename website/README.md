# Mechanic Connect JA — campaign website

Eight pages, mobile-first, plain PHP 8 + HTML/CSS/vanilla JS. No framework, no build step,
no npm. Built for Hostinger shared hosting.

The site's only job is to **shorten the distance between the problem and the request**.
Traffic arrives from short-form video, on a phone, mid-problem. Every extra step is a lead lost.

```
META / SOCIAL AD → WEBSITE / WHATSAPP / AI → QUALIFIED NEED → APP REQUEST or BOOKING
→ SERVICE PROVIDER → COMPLETED TRANSACTION → REVENUE → FOLLOW-UP / REVIEW
```

> **This site has not been deployed.** The build is complete and every gate that can be run
> without the hosting account has been run. Deployment is blocked on Hostinger access —
> see [Risk note](#risk-note) item 1 and [Deploying](#deploying).

---

## 1. Layout

```
website/                     → deploys to public_html/ (or public_html/staging/ first)
  config.php                 ALL client variables. The only file with the WhatsApp number.
  partials/
    head.php                 meta, fonts, JSON-LD
    header.php               sticky header + menu
    footer.php               footer + sticky mobile bar + scripts
    form.php                 the four lead forms
    fillme.php               amber placeholder + image slot components
  index.php  roadside.php  inspection.php  parts.php
  services.php  join.php  apps.php  faq.php
  thanks.php                 post-submit confirmation, one per type via ?type=
  404.php  submit.php
  styles.css  app.js  .htaccess  robots.txt  sitemap.xml
  assets/img/  assets/logo/
  check.sh                   the automated gates
mc-leads/                    created by submit.php, OUTSIDE public_html
  leads.csv  uploads/  rate/  .htaccess
```

`website/` maps to the web root. It is a subdirectory here because this repository also holds
the WhatsApp enquiry agent; nothing outside `website/` is uploaded.

---

## 2. Deploying

### 2.1 Before you touch the account — discovery (not yet done)

This is a **live business site on a live domain**. Treat it as production from the first
keystroke. Before uploading anything, answer all four in writing:

1. List `public_html` and report what is actually there.
2. Identify the existing site: WordPress, a site builder, static HTML, or something else.
   **If it is WordPress, stop.** Dropping loose `.php` files into a WordPress `public_html`
   will conflict with its rewrite rules — report before proceeding.
3. Confirm PHP 8.0+ and that `mail()` is enabled.
4. Confirm whether `mechanic-connectja.mechanic-connect.net` is the primary domain, a
   subdomain or an addon domain, and which directory it maps to.

### 2.2 Backup — hard gate

Take a **full backup of the existing `public_html`** (hPanel → Files → Backups, or download
the directory over SFTP). Confirm it exists and is complete before uploading anything.

**Record the backup location here when it is taken:**

```
Backup taken   : <not yet taken>
Location       : <not yet taken>
Verified by    : <not yet taken>
```

**No backup, no deploy.**

### 2.3 Staging first

1. Upload the contents of `website/` to `public_html/staging/`.
2. Add `public_html/staging/robots.txt` containing `Disallow: /`. Every staging page already
   emits `<meta name="robots" content="noindex, nofollow">` automatically — `partials/head.php`
   detects `/staging/` in the request path.
3. Run the gates in §4 against the staging URL.
4. Only after the client has reviewed staging **and the amber boxes are filled** does anything
   move to the live path.
5. Keep the staging copy for the next round of edits.

### 2.4 Uploading

**hPanel File Manager:** compress `website/` to a zip, upload into `public_html/staging/`,
extract, then delete the zip. Confirm `.htaccess` came across — File Manager hides dotfiles
until you enable "show hidden files".

**SFTP:**

```bash
# from the repository root
sftp -P 65002 <hostinger-user>@<hostinger-host>
> cd public_html/staging
> put -r website/*
> put website/.htaccess
```

`mc-leads/` is created automatically by `submit.php` on the first submission, one level above
the site directory. Nothing to upload.

### 2.5 Going live

Move the files from `public_html/staging/` to `public_html/`, keeping the staging copy. Then
re-run `./check.sh` **without** `--staging`: it exits non-zero while any amber box remains.

---

## 3. Changing things

| What | Where | Notes |
| --- | --- | --- |
| **WhatsApp number** | `config.php` → `MC_WHATSAPP` | Digits only, country code first. One line, nothing else. `check.sh` gate 3 fails the build if the number appears anywhere else. |
| **Inspection price** | `config.php` → `MC_INSPECTION_PRICE` | Also update the `offers.price` value in `inspection.php`'s JSON-LD block. |
| **Address, hours, coverage, app links, lead email, phone** | `config.php` | Replace the `FILL ME …` string with the real value. The amber box disappears automatically. |
| **Emergency numbers** | `config.php` → `MC_EMERGENCY_LINE` | Confirm in writing first. See risk note 3. |
| **Photos** | drop files into `website/assets/img/` | See §3.1 for the exact filenames and sizes. |
| **Logo** | replace `website/assets/logo/mechanic-connect.svg` | Also `favicon.svg` and `apple-touch-icon.png` (180×180). |
| **Brand colours** | `styles.css` → the `:root` token block | Four brand tokens at the top. Everything else derives from them. |
| **After editing `styles.css` or `app.js`** | bump `?v=1` in `partials/head.php` and `partials/footer.php` | They are cached for a year. |

### 3.1 Photos the client needs to send

Every image slot renders a labelled box stating its exact size until the file exists. No stock
automotive photography ships on this site.

| File → `assets/img/` | Size | What it must be |
| --- | --- | --- |
| `hero-ohpel.jpg` | 1600 × 900 | A real photo of OH-PEL's own work. Homepage hero. |
| `app-inspection-1/2/3.png` | 390 × 844 each | Stills from the supplied inspection booking screen recording. |
| `app-customer-1/2.png` | 390 × 844 each | Real Customer App screenshots. |
| `app-garage-1/2.png` | 390 × 844 each | Real Garage App screenshots. |
| `og-default.jpg` | 1200 × 630 | Social share image. Referenced by every page's Open Graph tags. |

---

## 4. Running the gates

```bash
cd website
./check.sh --staging          # placeholders expected; everything else must pass
./check.sh                    # live readiness: also fails on any remaining amber box
./check.sh --staging --forms  # ALSO submits all four forms end to end
```

`--forms` writes real rows into `../mc-leads/leads.csv`. **Never run it against production.**

`check.sh` boots `php -S` and greps the **rendered HTML**, not the PHP source. Scanning source
produces constant false hits (`<meta` contains "eta", `details` contains "eta", `unverified`
contains "verified") and misses anything a template composes at runtime.

---

## 5. Reading leads

Two copies of every lead, and the CSV never depends on email working.

**CSV — the record of truth.** `mc-leads/leads.csv`, one level above the web root, not
reachable over HTTP. Download it over SFTP or through hPanel File Manager. One header row and
one row per lead, using a fixed superset of columns across all four lead types; a lead leaves
the columns it does not use empty. Photos land in `mc-leads/uploads/` and the row names the file.

**Email.** Each lead is also emailed to `MC_LEAD_EMAIL` with the subject
`[MC LEAD] <type> — <name> — <parish or location>`. If `mail()` fails the lead is still written
to the CSV and the visitor still reaches the thank-you page. **A lead is never lost to a mail
error.** If the CSV write ever fails, the email says so explicitly.

Adding a column to `leads.csv`: append it to `mc_csv_columns()` in `submit.php` — **append
only**. Inserting or renaming a column shifts every historical row out of alignment.

---

## 6. Campaign links and attribution

Add `?src=` to any link pointing at this site:

```
https://mechanic-connectja.mechanic-connect.net/roadside?src=tt-roadside-01
https://mechanic-connectja.mechanic-connect.net/inspection?src=meta-inspection-03
https://mechanic-connectja.mechanic-connect.net/?src=ig-bio
```

Convention: `<platform>-<offer>-<number>` — `tt` TikTok, `meta` Facebook/Instagram ads,
`ig` Instagram organic, `fb` Facebook organic, `gg` Google.

The value is read on load, persisted in `sessionStorage`, carried across internal navigation,
written into a hidden field on every form, and appended to every WhatsApp pre-filled message.
Where there is no `?src=`, the page's own marker is used (`web-roadside`, `web-inspection`,
`web-parts`, `web-join`), so an enquiry is attributable even without a campaign link. Default
is `direct`.

### 6.1 How the WhatsApp agent reads it

Every pre-filled message ends with one ref token, `[ref: web-<TAG>-<src>]`:

```
Hi Mechanic Connect, I need Roadside Assistance. [ref: web-RA-tt-roadside-01]
```

The WhatsApp enquiry agent parses this with `classify.ts`:

- `web` → `resolveSource()` maps the token to the **Website** lead source. Without it a slug
  like `tt-roadside-01` resolves to Other/Unknown.
- `<TAG>` → `tagFromRef()` reads the KB §19 campaign tag, so the lead lands in the right
  campaign bucket. Each page sets its own: RA, INS, PART, OHPEL, MEC, APP.
- `<src>` → the raw campaign slug, kept for reporting granularity.

**Never put a bare campaign tag — `RA`, `INS`, `PART`, `MEC`, `GAR`, `APP`, `OHPEL`, `EDU` —
inside a `?src=` slug.** `tagFromRef()` scans tags in a fixed order and takes the first hit
anywhere in the token, so `?src=meta-RA-01` used on the inspection page would be tagged RA
rather than INS. Write `?src=meta-roadside-01` instead.

Only one ref goes in each message: `refFromText()` matches `ref[:=]` and takes the **first**
match, so a second token appended after the bracket would never be read.

---

## 7. Outstanding checklist — what the client must supply

Sixteen items. Each renders as an amber box on staging, and each blocks the live deploy.
Generated by `./check.sh --staging` — re-run it to regenerate this list.

| # | Item | Page(s) | Exactly what is needed |
| --- | --- | --- | --- |
| 1 | **Emergency numbers** | /roadside | The exact numbers to publish (police, fire, ambulance), confirmed in writing. Publishing an unverified emergency number is the single most dangerous thing this site could do. |
| 2 | **The official 15 inspection points** | /inspection | The final list, signed off by OH-PEL management. The knowledge base forbids publishing or inventing these before sign-off. |
| 3 | **Workshop address** | footer, /services | OH-PEL AUTO street address, exactly as it should be published. |
| 4 | **Workshop hours** | footer, /services | The days and times the workshop is open. |
| 5 | **Roadside coverage** | footer, /roadside | Which parishes are actually served today, in writing. |
| 6 | **Roadside hours** | /roadside | The hours roadside enquiries are actually answered. **Do not write "24/7" unless confirmed in writing** — the claims gate blocks it. |
| 7 | **Voice phone number** | footer | A number for the `tel:` link, or written confirmation that WhatsApp is the only contact channel. |
| 8 | **Lead email address** | (config only) | Where lead notifications are sent. Until supplied, leads reach the CSV only. |
| 9 | **Inspection offer end date** | /inspection | The date the promotional price ends, or the word "ongoing". |
| 10 | **Customer App — App Store URL** | /apps | The published store URL. |
| 11 | **Customer App — Google Play URL** | /apps | The published store URL. |
| 12 | **Garage App — App Store URL** | /apps | The published store URL. |
| 13 | **Garage App — Google Play URL** | /apps | The published store URL. |
| 14 | **Payment methods** | /faq | The methods customers may actually use, in writing. |
| 15 | **Onboarding requirements** | /join | The documents, qualifications or steps someone needs to join. |
| 16 | **Apprenticeship eligibility** | /join | The eligibility and selection rules, so the page can say who qualifies. |

Plus, not amber boxes but still outstanding:

- **Brand palette and logo files.** Shipped with the neutral automotive fallback the build
  prompt specifies. See risk note 2.
- **Photography.** See §3.1.
- **The WhatsApp number decision.** See risk note 4.

---

## 8. Gate report

Run: `./check.sh --staging --forms`, plus a headless Chromium pass at 390×844.
Every number below is measured, not estimated.

| # | Gate | Result |
| --- | --- | --- |
| 1 | No unfilled placeholder ships to live | **PASS (staging) / BLOCKS LIVE** — 16 outstanding items, each an amber box. Full list in §7. |
| 2 | Claims scan | **PASS** — no banned claim language in rendered output outside three documented negations. |
| 3 | One WhatsApp number, one place | **PASS** — no `wa.me` or `876` outside `config.php`; exactly 1 distinct number in rendered output. |
| 4 | Every form submits end to end | **PASS locally** — all four types → 303 → correct `thanks.php?type=`, row in `leads.csv`, `src=test-01` captured. **Email delivery unverified** (no `MC_LEAD_EMAIL`, no mail server here). Re-run on staging. |
| 5 | Forms work with JavaScript disabled | **PASS** — every gate-4 request is a plain HTTP POST with no JS involved. |
| 6 | Roadside completes in under 30s at 390px | **PASS — 22.1s** at a brisk typing rate, **29.5s** at a deliberately slow 250ms/character, **22.6s** using "Use my current location". Automated interaction timing, not a human trial. |
| 7 | Lighthouse mobile ≥ 90 ×4 | **NOT RUN** — Lighthouse is not installed here and the sandbox cannot reach the fonts CDN. Must be run against staging. |
| 8 | Loads under 2s on throttled 4G | **PASS — 0.54s** load, 0.52s DOMContentLoaded, 5 requests, ~53KB per page on Slow 4G (1.6 Mbps / 150ms RTT). Measured with the fonts request aborted and with photo placeholders, so **re-measure once the real images land**. |
| 9 | Accessibility | **PASS** — one `<h1>` per page, correct heading order, every input has a bound `<label>`, visible focus states, `prefers-reduced-motion` respected, 40 keyboard-focusable elements on /roadside. Contrast: worst body text **4.66:1** site-wide (floor 4.5) and **7.09:1** on /roadside (floor 7); worst control **4.64:1**. |
| 10 | `leads.csv` not reachable over HTTP | **PARTIAL** — `mc-leads/` is outside the web root, carries a `deny` `.htaccess`, and no probe returned lead data locally. `php -S` ignores `.htaccess` and falls back to `index.php`, so **the authoritative check is on Apache at the staging URL**. |
| 11 | SEO | **PASS** — unique title and meta description on all 8 pages, Open Graph tags, `AutoRepair` + `Service` + `FAQPage` JSON-LD, all valid JSON. **Schema not yet validated at validator.schema.org** (needs a public URL). Descriptions name the service and Jamaica but not specific parishes — see risk note 5. |
| 12 | Backup confirmed before upload | **NOT DONE** — no Hostinger access. Hard blocker. §2.2. |
| 13 | No invented content | **PASS** — no fake reviews, counts, ratings, hours, coverage areas, app links or prices. The only published price is J$1,500. Every unsupplied item is an amber box naming what is needed. |

### 8.1 Gate 2 — the three justified negations

The scan hunts claim words. These three sentences exist precisely to **deny** the claim the
scan is hunting for, and two of them are required verbatim by the build prompt:

1. *"Response times depend on provider availability and the time of day, and are not
   guaranteed."* — footer, required by §2.4.
2. *"It is not a confirmed booking and it does not assign a provider."* — footer and /faq.
3. *"…or tell you a provider is on the way before one has actually taken the job."* — /faq,
   "What won't you do?".

They are listed in the `ALLOW` block in `check.sh` with this justification. Anything added to
that list needs the same.

### 8.2 Gate 9 — the contrast rule actually applied

Body text holds the page floor: 4.5:1 site-wide, 7:1 on /roadside. **Buttons and other controls
hold 4.5:1** — above the WCAG AAA large-text bar and well above the 3:1 required for UI
contrast. Forcing a 7:1 fill would mean a near-black WhatsApp green, costing recognition for no
legibility gain. Flagging this explicitly rather than quietly passing it.

---

## Risk note

Stated plainly. Items 1 and 4 can stop the launch.

**1. There is no Hostinger access in this environment, so nothing has been deployed and
nothing has been discovered.** Four unknowns are unresolved: what is already in `public_html`,
whether it is WordPress, the PHP version, and which directory the domain maps to. **If the
existing site is WordPress, this build cannot simply be dropped in** — loose `.php` files will
collide with WordPress's rewrite rules, and that is a change of plan, not a deployment detail.
No backup has been taken. Gates 4, 7, 10 and 12 stay open until someone with the account runs
§2.1 and §2.2.

**2. The brand palette is a placeholder.** `mechanic-connectja.mechanic-connect.net` is not
reachable from this environment and no logo files were supplied, so the palette could not be
sampled. The site ships the neutral automotive fallback the build prompt specifies — deep
charcoal, white, one high-visibility accent — with every colour in a single `:root` token block
marked `FILL ME`. The header logo is a text-only stand-in using the business name; it invents
no mark and no brand colour. Replacing the four brand tokens updates the whole site.

**3. The emergency numbers are not published, deliberately.** The build prompt supplied
candidate numbers with an instruction to confirm them first. An unverified emergency number on
a roadside page is the most dangerous thing this site could carry, so /roadside currently
renders the safety instruction *without* numbers, plus an amber box. The instruction — call the
emergency services first — is true and useful on its own. **Get the numbers confirmed in
writing before launch.**

**4. The WhatsApp number decision is still open.** The site ships 876-470-3144, the approved
campaign number from brief §17. A separate dedicated number is being provisioned for the AI
enquiry agent and it has not been decided which is public-facing. The build is ready either
way: the number is in `config.php` and nowhere else, and gate 3 keeps it that way. But **the
number on all campaign creative depends on this decision**, so it needs settling before ad
spend starts, not after.

**5. Meta descriptions name Jamaica, not specific parishes.** Gate 11 asks for parishes. Naming
parishes in a page description reads as a coverage claim, and roadside coverage is outstanding
(checklist item 5). Once the real coverage list arrives, add those parishes to the `$mc_desc`
line in `roadside.php` and `services.php`.

**6. `mail()` on Hostinger shared hosting is unreliable for deliverability.** Lead emails will
often land in spam, and shared-host `mail()` has no bounce handling. The CSV is written first
and never depends on the email, so no lead is lost either way — but **do not treat the inbox as
the source of truth.** If lead email matters, the fix is SMTP through a real sender
(the client's Google Workspace, or a transactional provider on the client's account).

**7. The commission figures on /join are published.** 15% on completed jobs, minimum J$500,
maximum J$25,000, "subject to the applicable platform terms" — the approved wording from the
knowledge base. It is the one commercial figure on the site besides the inspection price.
Confirm OH-PEL is comfortable with it being public on the website and not only quoted in
conversation.
