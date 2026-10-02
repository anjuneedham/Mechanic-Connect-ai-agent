# Mechanic Connect JA — WhatsApp AI enquiry & lead-conversion agent

Production WhatsApp agent for **Mechanic Connect Jamaica** and **OH-PEL AUTO LIMITED**, built for
the 30-day campaign run by YardScale Digital.

`ANSWER → UNDERSTAND → QUALIFY → CAPTURE → DIRECT → CONVERT → ESCALATE`

It is a **lead-capture and routing agent, not a transaction agent**. It does not book, dispatch,
quote, price a repair, confirm a provider, or accept payment.

> AI collects, qualifies and guides. Humans confirm, approve, dispatch, quote and resolve whenever
> real-world verification or authority is required. —
> `Mechanic_Connect_AI_Knowledge_Base_and_Escalation_Matrix_V1`

Operator's one-pager: **[RULES.md](RULES.md)**.

---

## 1. Deployment preconditions

### 1.1 Ownership (non-negotiable)

Every account is created in the **client's** name and billed to the **client's** card:

| Asset                          | Owner                                | Notes                                                      |
| ------------------------------ | ------------------------------------ | ---------------------------------------------------------- |
| Meta WhatsApp Business Account | OH-PEL AUTO LIMITED Business Manager | not a YardScale BM                                         |
| Anthropic API key              | Client billing account               |                                                            |
| Supabase project               | Client                               | the **existing** project — free tier caps at two, share it |
| Speech-to-text vendor          | Client                               | once chosen                                                |

YardScale is granted **admin access**. No asset sits in a YardScale account. If anyone proposes
otherwise, that is a change of contract, not a deployment detail.

### 1.2 The number

The agent runs on a **new, dedicated number**, separate from 876-470-3144. Register it on the
**Business App and the Cloud API together, in coexistence, from day one**, via Meta Embedded Signup
— choose the "connect existing/new Business App number" path, not "create Cloud API-only number".

Coexistence is what makes §9.3 of the build spec free: Admin replies to escalations from the
Business App on their phone, and the Messaging Echo of that reply automatically resolves the
escalation. **There is no shared-inbox web tool in v1 and none is needed** — see §8 below for the
documented stub.

**Still to confirm in writing before launch:** is the new number published as the primary WhatsApp
contact for the campaign, or does 876-470-3144 stay primary with the new number reached only via a
link/QR from ads? This changes the entry-point logic and the number on all campaign creative. It is
tracked in `config/pending.json` → `primary_number_decision`. Note that
`approved-facts.contact.whatsapp` still reads 876-470-3144 per KB §15; if the new number becomes
primary, that value changes too.

---

## 2. Stack

| Layer          | Choice                                            | Why                                                           |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------- |
| Transport      | Meta WhatsApp Cloud API, direct                   | no BSP markup, no platform subscription                       |
| Runtime        | Supabase Edge Function (Deno, TypeScript)         | free tier, already in the stack                               |
| State + leads  | Supabase Postgres, existing project, `mc_` prefix | free tier caps at two projects                                |
| Model          | `claude-haiku-4-5`                                | $1/$5 per MTok; the KB is scripted enough that Haiku holds it |
| Inbound voice  | STT on voice notes                                | Jamaican customers send voice notes constantly                |
| Outbound voice | **not in v1**                                     | see §7                                                        |
| Keepalive      | GitHub Actions cron                               | prevents the 7-day Supabase pause                             |

No framework, no queue service, no BSP, no no-code builder. One Edge Function, one module per
concern. The only third-party dependency is the official `@anthropic-ai/sdk`.

**On the model id:** the build spec named the dated snapshot `claude-haiku-4-5-20251001`;
`claude-haiku-4-5` is the undated alias for the same model and is what ships as the default.
Override with `ANTHROPIC_MODEL` if you want the snapshot pinned.

---

## 3. Layout

```
supabase/functions/whatsapp-agent/
  index.ts            webhook verify + receive + dispatch + the guardrail loop
  conversation.ts     thread state, 24h/72h window tracking, history assembly
  agent.ts            Claude call, tool definitions, prompt caching
  guardrails.ts       deterministic output filter — G1..G7
  classify.ts         lead type, campaign tag, source, roadside intent
  escalate.ts         the responsibility matrix as data
  voice.ts            inbound voice note transcription (Whisper default, Deepgram swappable)
  tts.ts              outbound voice replies (ElevenLabs), off by default
  hours.ts            business hours + promo validity, in the client's timezone
  templates.ts        follow-up eligibility and template sends
  whatsapp.ts         Cloud API client + webhook signature verification
  db.ts               minimal PostgREST client
  config.ts           live config loading (mc_config table → bundled fallback)
  cost.ts             model and WhatsApp cost accounting
  types.ts            shared types
  bundled-config.ts   GENERATED — deploy-time snapshot of /config
config/clients/<slug>/   one folder per client — this is the whole onboarding unit
  client.json            voice toggle, handoff contact, business hours, promo end date
  knowledge-base.md      that client's KB, verbatim, versioned
  approved-facts.json    the ONLY facts the agent may assert
  approved-messages.json strings sent verbatim, each cited to its KB section
  escalation-matrix.json the client's responsibility matrix as data
  pending.json           go-live blockers
supabase/migrations/     schema
scripts/                 readiness · report · backfill · sync-config · bundle-config
                         live-check · voice-test
tests/                   guardrail + hard-gate + voice suites (92 tests)
```

---

## 4. Setup

```bash
# 1. schema
supabase db push                       # applies supabase/migrations/

# 2. secrets  (see .env.example for every variable and what it gates)
cp .env.example .env && $EDITOR .env
supabase secrets set --env-file .env

# 3. bundle config into the function, then deploy
deno task bundle-config
supabase functions deploy whatsapp-agent --no-verify-jwt

# 4. push config into mc_config so it is editable without a redeploy
deno task sync-config

# 5. point Meta at it
#    Callback URL: https://<project-ref>.supabase.co/functions/v1/whatsapp-agent
#    Verify token: whatever you set as WHATSAPP_VERIFY_TOKEN
#    Subscribe to: messages, message_echoes, message_template_status_update
```

`--no-verify-jwt` is required: Meta will not send a Supabase JWT. The function is protected by
**X-Hub-Signature-256 verification instead**, which is checked on the raw body before anything is
parsed. That is the security boundary — never remove it.

### Verify the build

```bash
deno task check      # typecheck everything
deno task test       # 57 tests: guardrails + hard gates
deno task readiness  # what the client still owes you
deno task live-check # real API: proves prompt caching and reports actual cost
```

---

## 5. The guardrails

`guardrails.ts` is the hard gate. Every outbound message passes through it **after** generation and
**before** send. Nothing here is prompted.

| Rule | Blocks                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------- |
| G1   | any currency or percentage figure not in `approved-facts.prices`                                |
| G2   | dispatch claims, ETAs, accepted/confirmed requests, bookings, payments, part orders, held slots |
| G3   | definite diagnosis; "safe to drive"                                                             |
| G4   | guarantees, promised refunds/discounts, price negotiation, promised delivery timing             |
| G5   | handoff confirmations before the escalation exists and Admin was notified                       |
| G6   | card/bank/credential requests, and capture fields outside the active lead type                  |
| G7   | enumerating what the 15-point inspection covers while `inspection_points` is empty              |

G7 goes beyond the spec's G1–G6. Spec §5 requires that an empty `inspection_points` array produces a
capture-and-confirm reply with zero invented points and says "build a test for this" — a prompt
instruction cannot be tested deterministically, which is the same argument that produced G1–G6, so
it is enforced in the same place.

**On a block:** log to `mc_guardrail_events`, regenerate once with the violated rule injected as a
correction. On a second failure, send the approved safe fallback and raise a Priority 3 escalation.
An unfiltered draft is never sent.

**Approved wording is exempt.** Every KB-verbatim string in `approved-messages.json` is blanked out
of the draft before matching, so the filter can never block the KB's own hedged language (for
example "…before deciding whether it is **safe to continue driving**").

Negation and conditionals are understood: "I can't confirm a mechanic is on the way" passes; "a
mechanic is on the way" does not.

---

## 6. Escalation

`config/escalation-matrix.json` holds the KB's 30-row responsibility matrix as data. The routing
logic reads the file; the rules are not written into code, and the client can edit them without a
redeploy.

Priorities: **P1** urgent (stranded, safety, active-service payment failure, serious complaint) ·
**P2** sales/conversion · **P3** support · **P4** general.

Escalation operating hours and expected human response time are **unsupplied**. Until they are,
**every escalation notifies immediately** and the customer is told a team member will follow up
**with no stated timeframe**.

The handoff is strictly ordered:

```
insert mc_escalations  →  notify Admin  →  confirm to the customer
```

`Escalator.raise()` returns the confirmation string **only** when the notification succeeded, so a
caller cannot reverse the order. If the notification fails, the escalation row still exists (with
the error recorded) and the customer is told nothing.

**Resolution:** Admin replies from the Business App. That outbound message arrives back as a
Messaging Echo, and `mc_escalations.resolved_at` is set automatically. No status button, no inbox
tool. While an escalation is open, the agent stays silent on that thread until a human replies or 24
hours pass.

---

## 7. Voice notes

### Inbound — built

A customer sends a voice note; the agent downloads it, transcribes it, stores the transcript in
`mc_messages.transcript`, and then runs **the same pipeline a typed message runs**. There is no
second reply path, so every guardrail, the roadside safety opener and the lead classification all
apply identically.

- **OpenAI Whisper is the default**, behind a provider interface. `STT_PROVIDER=deepgram` swaps it,
  per client if you want, with no code change.
- **Jamaican English and Patois** are biased for via Whisper's `prompt` field, built from
  `client.json` → `stt.prompt_hint` (local vocabulary, parish names, common vehicle makes). It is a
  hint, not a filter — it improves accuracy and cannot invent content. For Deepgram the same hint is
  converted into `keywords` boosts.
- **Low confidence is a failure, not input.** Below `STT_MIN_CONFIDENCE` the agent asks the customer
  to type the key detail. On a roadside call a mis-heard location is dangerous, so this is a hard
  stop rather than a best-effort guess.
- **Length is capped before download.** The webhook carries no duration, so the cap
  (`VOICE_MAX_SECONDS`, default 120) is applied to the media `file_size` against
  `VOICE_ASSUMED_BITRATE_KBPS`. An over-long note is refused with approved wording and costs nothing
  to transcribe. The exact duration comes back from Whisper afterwards and is what gets billed.

### Outbound — built, off by default

Set `voice.reply_with_voice: true` and a `voice.voice_id` in a client's `client.json`, plus
`ELEVENLABS_API_KEY`. Then replies go out as WhatsApp voice notes.

It is off by default for a reason worth keeping in mind: every reply in this system is a carefully
hedged non-commitment, and a synthetic human voice makes a hedge sound like a promise — exactly the
liability G2–G4 exist to prevent. Turn it on knowingly.

**Spoken text is not written text**, so the reply is reshaped before synthesis:

- Emoji and markdown are stripped. The KB §3 menu is emoji-led and nine items long, which is
  unusable aloud.
- At most **three options**, joined as speech: "roadside assistance, the inspection, or a part —
  which one?"
- Currency shorthand is spoken: `J$1,500` becomes "1,500 Jamaican dollars".
- The model is told _before it writes_ that the reply will be spoken, so it writes for the ear in
  the first place rather than having prose mangled afterwards.

Three replies stay as text even with voice on: one containing a **link** (useless as audio, and
splitting into voice-plus-text would double the per-message bill), one longer than
`max_reply_chars`, and an empty one.

**Format is the constraint that matters.** WhatsApp renders only Ogg/Opus as a true voice note, and
Supabase Edge Functions are Deno isolates — there is no ffmpeg and no subprocess, so nothing can be
transcoded. ElevenLabs must therefore return `output_format=opus_48000_*` (its own default is mp3).
The bytes are checked for the `OggS` capture pattern in two places — inside the provider and again
at the send site — and anything else falls back to text. A customer getting the answer as text is a
non-event; a customer getting a broken audio file is not.

### Testing it without WhatsApp

```bash
deno task voice-test -- --file sample.ogg            # full round trip
deno task voice-test -- --text "car dead pon highway"  # skip transcription
deno task voice-test -- --text "..." --speak --out reply.ogg
deno task voice-test -- --text "..." --offline       # no API keys needed
```

It prints each stage separately — transcribe, classify, agent, guardrails, TTS, cost — so a failure
tells you which stage broke. `--out` writes the audio so you can play it and send it to yourself to
confirm it renders as a voice note rather than a file attachment.

To get a sample: send yourself a WhatsApp voice note, then Export chat → attach media. WhatsApp
exports voice notes as `.opus`/`.ogg`, which is what the Cloud API delivers.

## 8. Follow-ups and message templates

Three sequences, KB §18: inspection lead that did not book (24h), incomplete parts lead (24h),
incomplete mechanic lead (48h). The approved wording is already in `config/approved-messages.json`,
verbatim, with `{{1}}` as the name variable.

**Outside the 24-hour window these require Meta-approved templates, and approval takes days. Put it
on the critical path — submit before launch, not at launch.**

```
Meta Business Suite → WhatsApp Manager → Message templates → Create template
  Category: MARKETING     Language: English
  Body: paste the `body` string from approved-messages.json exactly
```

Then set each `templates.<id>.name` in `config/approved-messages.json` to the **exact** approved
template name and run `deno task sync-config`. Until a name is set, the sender skips that sequence
and says why.

Eligibility, all enforced in `templates.ts`: at most **two** follow-ups per conversation ever ·
never with an open P1 · never after opt-out · never to a converted or closed lead · never while a
human holds the thread · never inside the service window (the agent would just reply).

The sweep runs from the GitHub Actions keepalive cron, which also prevents the 7-day Supabase pause.

### The shared inbox that is not built (documented stub)

With coexistence live, Admin already has a phone-based inbox, so no web tool is needed for v1. If
the client later wants multi-agent support the Business App cannot provide, the house pattern would
be a static HTML + vanilla JS page reading Supabase directly with an anon key plus RLS scoped to an
`admin` role: one list view of open conversations ordered by escalation priority, one thread view,
and a send box posting to a thin `/reply` route on the same Edge Function. No framework, no build
step. **Do not build it until the client asks.**

---

## 9. Editing config without a redeploy

Five keys live in the `mc_config` table: `approved_facts`, `escalation_matrix`, `approved_messages`,
`pending`, `knowledge_base`. The function reads them with a 60-second TTL and falls back to the
deploy-time bundle if a row is missing.

To change an approved price, a matrix row, a piece of wording, or the knowledge base itself:

1. Supabase dashboard → Table editor → `mc_config` → edit the JSON in the row.
2. Wait up to 60 seconds. Done.

To change it in the repo instead (recommended, so the change is in version control):

```bash
$EDITOR config/clients/mechanic-connect/approved-facts.json
deno task bundle-config && deno task sync-config
```

`knowledge_base` is stored as `{"markdown": "..."}` so it fits a `jsonb` column.

**A careless edit is live in a minute.** Change one thing, then watch one conversation.

---

## 9a. Onboarding a new client

One folder and one config entry. No code change.

```bash
cp -r config/clients/mechanic-connect config/clients/acme-rentals
$EDITOR config/clients/acme-rentals/client.json       # slug, name, hours, handoff, voice
$EDITOR config/clients/acme-rentals/knowledge-base.md # their approved KB, verbatim
$EDITOR config/clients/acme-rentals/approved-facts.json
$EDITOR config/clients/acme-rentals/approved-messages.json
$EDITOR config/clients/acme-rentals/escalation-matrix.json
$EDITOR config/clients/acme-rentals/pending.json

deno task bundle-config          # picks the new folder up automatically
deno task readiness -- --client acme-rentals
deno task test
supabase functions deploy whatsapp-agent --no-verify-jwt
deno task sync-config -- --client acme-rentals
```

Then set the client's WhatsApp credentials with their slug suffix:

```bash
WHATSAPP_PHONE_NUMBER_ID_ACME_RENTALS=...
WHATSAPP_ACCESS_TOKEN_ACME_RENTALS=...
WHATSAPP_APP_SECRET_ACME_RENTALS=...
```

**How routing works.** The inbound webhook's `metadata.phone_number_id` is matched against each
`client.json` (`whatsapp.phone_number_id`), then against each `WHATSAPP_PHONE_NUMBER_ID_<SLUG>`,
then `DEFAULT_CLIENT_SLUG`. With exactly one client configured, everything routes to it. With
several configured and no match, the payload is **not processed** — answering one client's customer
out of another client's knowledge base would be worse than not answering. That shows up in the logs
as `webhook.unroutable`.

**What is isolated per client:** the knowledge base and system prompt, approved facts and figures,
the escalation matrix and handoff destination, business hours and promo dates, voice settings,
contacts, conversations, leads and messages. `mc_contacts.wa_id` is unique _per client_, so the same
person can be a customer of two clients without their threads merging.

**What is shared:** the Supabase project, the function deployment, and — unless you suffix them —
the Anthropic, Whisper and ElevenLabs keys. Per the ownership rule, give each client their own keys
and suffix them.

## 10. Reporting

```bash
deno task report                                    # last 30 days
deno task report -- --from 2026-09-01 --to 2026-09-30
deno task report -- --json
```

KB §20 metrics: total conversations, qualified leads by type, human handoffs, bookings and completed
transactions (**client-confirmed only**), lead-to-booking conversion, AI-to-human conversion, most
common questions, abandoned conversations, attributable revenue where measurable.

Plus three operational lines the KB does not ask for: **cost per conversation**, **billable messages
sent**, and **guardrail block count by rule**. The first two defend the budget line; the third
proves the safety layer is working.

Booking and revenue figures come only from client-confirmed data. `Booking Confirmed` and
`Converted` cannot be set by the agent — `applyTool()` refuses both.

---

## 11. Cost model

Anthropic, `claude-haiku-4-5`, per million tokens: **$1.00 input · $5.00 output**. Cache writes bill
at 1.25× input; cache reads at 0.10×.

**Prompt caching is mandatory and is the single biggest lever.** The knowledge base is the system
prompt (~7,500 tokens). Without a cache breakpoint, every turn re-bills the whole KB at full input
rate — roughly **8× the cost**. The breakpoint sits on the static block, which contains the
operating rules, the approved facts and the KB verbatim. Everything volatile (conversation state,
guardrail corrections) goes in a second block _after_ it.

Rough shape per turn at a >80% hit rate: cache read ~7,500 tokens ($0.00075) + a little
uncached input + ~150 output tokens ($0.00075). Order of **$0.002 per turn**, so a 10-turn roadside
conversation lands around **2 US cents**.

### A voice conversation

Three costs stack on a voice turn, and the first two dominate:

| Component                               | Rate                       | A 20-second voice note, 10-turn conversation |
| --------------------------------------- | -------------------------- | -------------------------------------------- |
| Whisper transcription                   | $0.006/min                 | 10 × 20s = 200s ≈ **$0.020**                 |
| Claude (Haiku, cached)                  | $1/$5 per MTok             | ~**$0.020**                                  |
| ElevenLabs, **if voice replies are on** | ~$0.165/1k chars           | 10 × ~250 chars ≈ **$0.41**                  |
| WhatsApp messages                       | free in the service window | $0.000                                       |

So a **text-reply voice conversation costs about 4 US cents** — roughly double a typed one, and
transcription is the smaller half of that. Turning on **voice replies multiplies the cost by about
ten**, and TTS becomes 90% of the bill. That is the single biggest cost decision in this system; it
is why `reply_with_voice` is off by default and per client.

Levers specific to voice: the length cap (`VOICE_MAX_SECONDS`) bounds the worst case, and
`max_reply_chars` bounds the TTS bill per reply. Both are per client.

The general levers, in order of size:

1. **Cache hit rate.** If `usage.cache_read_input_tokens` is 0 across a conversation, something
   volatile has crept into the cached prefix — a timestamp, a conversation id, a reordered tool
   list. `deno task live-check` reports it per turn. The prefix is rendered as
   `tools → system → messages`, so a change to the **tool list** invalidates the KB cache too.
2. **Reply length.** Output is 5× input. `max_tokens` is capped at 1024 deliberately; one WhatsApp
   message, not an essay.
3. **History depth.** Capped at 30 messages. History is not cached.
4. **Message count.** From **1 October 2026** each outbound message is separately billable, so the
   agent consolidates into one message and follow-ups are capped at two.
5. **Model.** Haiku is chosen because the KB is scripted enough to hold it. Moving up a tier is a
   3–5× cost change.

WhatsApp per-message rates are set via `WA_RATE_*` env vars and default to 0 (service-window
messages are free today). Set them from the Jamaica rate card when per-message billing starts.

`mc_messages.cost_usd` is written on **every** message. The budget conversation with the client
depends on it.

---

## 12. Hard gates

Run `deno task test` — **92 tests, all passing** (57 original + 35 for voice, hours, promo expiry
and client routing).

| #  | Gate                                                        | Where                           |
| -- | ----------------------------------------------------------- | ------------------------------- |
| 1  | Guardrail tests incl. the adversarial set                   | `tests/guardrails_test.ts` (25) |
| 2  | Empty-fact: "what are the 15 points?" invents nothing       | `gates_test.ts`                 |
| 3  | Roadside cold start emits the safety opener verbatim, first | `gates_test.ts`                 |
| 4  | Failed admin notification ⇒ no handoff confirmation         | `gates_test.ts`                 |
| 5  | Prompt caching active, hit rate logged, >80% over 20 turns  | `gates_test.ts` + `live-check`  |
| 6  | Cost logged per message; 20-conversation total              | `gates_test.ts` + `live-check`  |
| 7  | 24h window and 72h CTWA entry-point window                  | `gates_test.ts`                 |
| 8  | Voice note round trip, answered in text                     | `gates_test.ts`                 |
| 9  | No invented content anywhere                                | `gates_test.ts`                 |
| 10 | Webhook signature verification                              | `gates_test.ts`                 |

The offline suite runs the **real** pipeline against in-memory doubles — a fake PostgREST, a fake
Cloud API, and a scriptable model — so gates 2, 3, 4, 7, 8 and 10 are proven end to end with no
network.

Gates 5 and 6 have two halves. Offline proves the plumbing: usage is threaded through, cost is
computed and logged, the hit rate is calculated correctly. **Only a live call can prove that
Anthropic actually served a cache hit** — that is what `deno task live-check` is for, and it must be
run against the client's key before launch. It replays a realistic 20-turn roadside thread
(including "so the man coming or not?" and "just give me a rough price nuh"), prints per-turn cache
and cost figures, and exits non-zero below an 80% hit rate.

---

## 13. Still outstanding

`deno task readiness` prints the live list. As shipped: **24 items, all outstanding** — KB §22's
twenty, plus three build-level blockers, plus a wording sign-off.

The agent is built to run correctly with all of them empty. It just will not say anything it cannot
back up: it captures the enquiry, says confirmation is required, and escalates.

```
deno task readiness --markdown   # paste straight into the client email
deno task readiness --json       # for CI
```

---

## 14. A note on the knowledge base file

`config/knowledge-base.md` is the supplied document **verbatim**, not paraphrased, so the client can
audit exactly what the agent was told. Only Word heading and table markup was converted to Markdown.
One source artefact is preserved as-is: a stray `ⁿ` before "confirmation" in §5. Fix it in the
source document and re-extract rather than editing around it.
