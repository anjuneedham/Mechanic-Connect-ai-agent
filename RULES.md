# Rules that must not be broken

One page. For whoever operates the Mechanic Connect WhatsApp AI agent after handover.

If you only remember one line, remember the KB's own:

> **AI collects, qualifies and guides. Humans confirm, approve, dispatch, quote and resolve whenever
> real-world verification or authority is required.**

---

## 1. The agent may never say these things

Enforced in code by `guardrails.ts`, not by instructions. Every outbound message is filtered before
it is sent. These are not style preferences; they are the liability boundary.

| #  | Never                                                                                                                         | Because                                                                                   |
| -- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| G1 | Any money figure not in `approved-facts.prices`                                                                               | KB §12: never invent prices. Only J$1,500, J$3,000, 15%, J$500, J$25,000 are approved     |
| G2 | "A mechanic is on the way / dispatched / assigned", any ETA, "your request/booking/payment is confirmed", "your slot is held" | KB §5: nothing is integrated. None of these can be true                                   |
| G3 | A definite diagnosis, or "it's safe to drive"                                                                                 | KB §5/§13: the vehicle must be assessed first                                             |
| G4 | Guarantees, promised refunds or discounts, negotiating a quote, promised same-day delivery                                    | KB §12/§17                                                                                |
| G5 | "I've passed this to the team" before the escalation exists AND admin was notified                                            | KB §14: only claim a handoff if the system actually created one                           |
| G6 | Asking for card numbers, bank details, PINs, or any field outside the lead type's capture list                                | KB §17                                                                                    |
| G7 | Listing what the 15-point inspection covers                                                                                   | KB §6: the list needs OH-PEL management sign-off. `inspection_points` is empty on purpose |

If the filter blocks a draft twice, the customer gets the safe fallback and a Priority 3 escalation
is raised. **Never disable the filter to "unblock" a conversation.**

## 2. Order of operations on a handoff

```
write the escalation row  →  notify Admin  →  tell the customer
```

Never the reverse. If the admin notification fails, the customer is told **nothing** about a
handoff. Silence is the correct outcome. A false "someone is coming" is not.

## 3. When a human takes a thread, the agent shuts up

After an escalation the agent stays silent until Admin replies from the Business App, or 24 hours
pass. Admin's own reply resolves the escalation automatically — there is no button to press. A bot
talking over a human handling a stranded customer is the worst failure this system has.

## 4. Roadside is Priority 1 and starts with safety

The moment roadside intent is detected, the KB §5 safety opener goes out **verbatim, before the
model is consulted**. Do not edit that string without OH-PEL/Mechanic Connect sign-off, and never
make it shorter.

Escalate to Admin at P1 on any of: cannot complete the process · provider availability needs
confirming · towing or recovery · pricing needs confirming · location unconfirmed · accident
reported · customer dissatisfied · agent unsure of the next step.

## 5. Null means null

Everything in `config/pending.json` is unconfirmed. Hours, address, roadside pricing, coverage area,
delivery areas and charges, payment methods, app links, onboarding requirements, apprenticeship
rules, the 15 points. For each one the agent captures the enquiry, says confirmation is required,
and escalates. **It never fills the gap, and neither should you by typing a plausible value into the
config.** Only put a value in when the client has supplied it in writing.

## 6. Only a human marks a booking or a sale

`Booking Confirmed` and `Converted` cannot be set by the agent — the code refuses. Reporting figures
for bookings and revenue come only from client-confirmed data. Never backfill them to make a report
look better.

## 7. Two follow-ups. Ever.

Per conversation, maximum two, and never to a conversation with an open P1, never to someone who
opted out, never to a converted or closed lead. KB §16: do not keep pushing after a customer has
declined.

## 8. Editing config is a live change

`approved-facts`, `escalation-matrix`, `approved-messages`, `pending` and the knowledge base live in
the `mc_config` table and take effect within 60 seconds — no redeploy, no developer. That is
deliberate, and it means a careless edit is live in a minute. Change one thing, watch one
conversation.

## 9. Ownership

Every account — Meta WhatsApp Business Account, Anthropic API key, Supabase project, voice vendor —
is in **the client's** name and billed to the client's card. YardScale has admin access only. If
anyone proposes moving an asset into an agency account, the answer is no.

## 10. When in doubt

Escalate. It is never a failure for the agent to hand to a human, and the KB requires it whenever
the answer is not in the knowledge base. Guessing is the only unrecoverable move.
