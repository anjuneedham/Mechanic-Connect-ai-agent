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
  voice.ts            inbound voice note transcription (+ outbound stub)
  templates.ts        follow-up eligibility and template sends
  whatsapp.ts         Cloud API client + webhook signature verification
  db.ts               minimal PostgREST client
  config.ts           live config loading (mc_config table → bundled fallback)
  cost.ts             model and WhatsApp cost accounting
  types.ts            shared types
  bundled-config.ts   GENERATED — deploy-time snapshot of /config
config/
  knowledge-base.md      the KB, verbatim, versioned
  approved-facts.json    the ONLY facts the agent may assert
  approved-messages.json strings sent verbatim, each cited to its KB section
  escalation-matrix.json the KB's 30-row matrix as data
  pending.json           KB §22 blockers + three build blockers
supabase/migrations/     schema
scripts/                 readiness · report · backfill · sync-config · bundle-config · live-check
tests/                   guardrail + hard-gate suites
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

**Inbound is built.** Audio is downloaded, transcribed, stored in `mc_messages.transcript`, and
processed as ordinary text. The reply is always text. If transcription fails or confidence is below
`STT_MIN_CONFIDENCE`, the agent asks the customer to type the key detail — it never guesses at the
audio. On a roadside call a mis-heard location is dangerous.

The vendor is pluggable (`STT_PROVIDER=openai_compatible|deepgram`) because the account must be in
the client's name and the vendor is not chosen yet. While it is unset, voice notes get the approved
"please type it" reply.

**Outbound synthetic voice is deliberately excluded from v1:**

1. Every reply in this system is a carefully hedged non-commitment. A synthetic human voice makes a
   hedge sound like a promise — precisely the liability G2–G4 exist to prevent.
2. It doubles the vendor stack for a channel where text is already native.
3. Text is searchable, reviewable and exportable; the KB requires every conversation to be logged
   and reviewable.

`voice.ts` exports a stubbed `synthesize()` so it can be added later without restructuring.

---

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
$EDITOR config/approved-facts.json
deno task bundle-config && deno task sync-config
```

`knowledge_base` is stored as `{"markdown": "..."}` so it fits a `jsonb` column.

**A careless edit is live in a minute.** Change one thing, then watch one conversation.

---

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

The levers, in order of size:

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

Run `deno task test` — 57 tests, all passing.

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
