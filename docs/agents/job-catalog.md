# Celsius job catalog (draft, 18 Dec 2026)

Every Celsius role, the automations it takes over today, and its jobs. Role
names follow Gosamē's catalog so both companies speak the same language. The
code copy of this list is `packages/agents/src/roles.ts`; a test there checks
that every automation seeded into `agent_registry` belongs to exactly one role.

**Grouping changes nothing.** Each automation keeps running exactly as it does
today, behind its own off/shadow/armed switch on /agents, until its job is
moved onto the runtime when the role is born (plan phase 2 onwards). Job ids
below are proposed; a role's birth kit fixes them.

Levels: L0 human-led, L1 assisted, L2 supervised, L3 autonomous (charter § 3).

## 0. Agents Leader
The agents' manager. Writes birth kits, runs fortnightly reviews, recommends promotions, applies demotions, turns corrections into lessons, keeps this catalog complete.
Born 18 Dec 2026 (ported from Gosamē, `packages/agents/src/agents-leader/`).
- AL2 Scoreboard, daily 5:00 AM, with AL3 demotions applied in the same run. Ceiling L3.
- AL4 Promotions it makes itself, daily 6:00 AM, and the fortnightly review every other Monday. Ceiling L2.
- AL5 Corrections into lessons, daily 4:00 AM; a kept lesson is added to every proposal of its job. Ceiling L3.
- Later, with the roles they need: AL1 Morning Brief (with the Analyst), the Buyer grouping and Roster asks.
- Its cards are answered on /agents › Waiting on you.

## 0b. Forecaster (demand)
One forecast of each outlet's orders and net sales, by day and hour, with a range, scored every morning. Born 18 Dec 2026 at L1 (shadow), ported from Gosamē (`packages/agents/src/forecaster/`, birth kit `docs/agents/forecaster/birth-kit.md`). Takes over no automation yet; the labour gate's `revenue-forecast.ts` moves to it once F1 beats it.
- F1 Orders and net sales, next 7 days by hour, daily 5:00 AM. Ceiling L3.
- F4 Morning scorecard (yesterday vs forecast vs same day last week), in the same run. Ceiling L3.
- F2 per product, F3 13-week outlook, F5 data health: not built yet.

## 1. Buyer (procurement)
Born 23 Dec 2026 at L1 (`packages/agents/src/buyer/`, birth kit `docs/agents/buyer/birth-kit.md`). Order drafting, supplier chat and the verifiers stay as they are (off) until orders and receivings are reliable.
- B1 Deliveries not received, daily 10 AM. Ceiling L3.
- B2 Price watch from order lines, typing slips, second rises, Mondays 9 AM. Ceiling L3 to flag.
- B3 Short deliveries, daily 7 PM. Ceiling L3 to flag.
- B4 Supplier scorecard, the 1st. Ceiling L3.
- B5 Items with one supplier, the 1st. Ceiling L3 to flag.
- B6 Ask the supplier's WhatsApp group about late orders, daily 10 AM. A person approves each message. Ceiling L1.
- B7 Suggest orders: draft POs for items at or below their reorder point, daily 8 AM. The approver changes, approves or deletes each. Ceiling L1.

## 2. Stock controller (inventory and food cost)
Born 23 Dec 2026 at L1 (`packages/agents/src/stock-controller/`, birth kit `docs/agents/stock-controller/birth-kit.md`). Par recalculation, the consumption engine and count auto-approve stay as they are.
- S1 Count check against the records, in RM, with reasons, 4 times a day. Ceiling L3 under RM 50 a gap, L2 above.
- S2 Count discipline, daily 10 AM. Ceiling L3.
- S3 Losses review, Mondays 8 AM. Ceiling L3.
- S4 Transfers not received, daily 10 AM. Ceiling L3.
- S5 Use first, daily 8 AM. Ceiling L3.

## 3. Roster (scheduling and time)
Born 23 Dec 2026 at L1 (`packages/agents/src/roster/`, birth kit `docs/agents/roster/birth-kit.md`). The schedule generator, clock-out auto-close, labour variance and the overtime-request sync stay as they are.
- R1 Next week's roster not published, Thursdays and Saturdays 10 AM. Ceiling L3.
- R2 Yesterday's attendance, daily 9 AM. Ceiling L3.
- R3 Hours and overtime to decide before pay, Mondays 10 AM. Ceiling L2.
- R4 Labour against sales, Mondays 9 AM. Ceiling L3.

## 4. Talent (staff records)
Born 23 Dec 2026 at L1 (`packages/agents/src/talent/`, birth kit `docs/agents/talent/birth-kit.md`). Leaver deactivation, certificate reminders and the HR assistant stay as they are.
- T1 Onboarding not finished, Mondays 9 AM. Ceiling L3.
- T2 Probation reviews due, probation dates missing, Mondays 9 AM. Ceiling L2.
- T3 Leavers with no last day, Mondays 9 AM. Ceiling L3.
- T4 Certificates expiring, Mondays 9 AM. Ceiling L3.

## 5. Controller (the books)
| Job | Today | Ceiling |
|---|---|---|
| C1 Daily POS journals | `finance_eod` | L3 |
| C2 Post to the ledger | `finance_gl_post` | L3 |
| C3 Month-end close prep | finance-close-prep cron | L2 |
| C4 Data freshness across every source | `finance_warehouse` | L3 |

## 6. Payables (supplier bills)
Born 23 Dec 2026 at L1 (`packages/agents/src/payables/`, birth kit `docs/agents/payables/birth-kit.md`). Reading bills (`finance_ap_agent`) and bank matching (`finance_ap_match_apply`) stay as they are.
- P1 Bills paid twice, daily 8 AM. Ceiling L2 to flag.
- P2 Bills paid over a warning, daily 8 AM. Ceiling L2.
- P3 Bills still open, Mondays 9 AM. Ceiling L3.
- P4 Payments with no bill, Mondays 9 AM. Ceiling L3.
- Later: the payment run, once suppliers have payment terms (L1 until the owner sets a payment limit).

## 7. Reputation (reviews and search)
Born 23 Dec 2026 at L1 (`packages/agents/src/reputation/`, birth kit `docs/agents/reputation/birth-kit.md`). The 4-5 star auto-reply, the bad-review drafts and the daily snapshot stay as they are.
- RP1 Bad reviews with no reply, daily 10 AM. Ceiling L2 (published).
- RP2 The week on Google, Mondays 9 AM. Ceiling L3.
- (RP3, the Google Maps rank, moved to Marketing as M3 on 23 Dec 2026.)

## 8. Marketing (texts, local rank, Google Ads; key `growth`)
Born 23 Dec 2026 at L1 (Ammar: "add also the marketing agent for 1. sms 2. local
ranking 3. google ads"). Kit: `marketing/birth-kit.md`.
- M1 Today's texts, daily 11 AM. M2 What the texts brought back, Mondays 9 AM.
- M3 Google Maps rank, the 1st 9 AM (was Reputation's RP3, moved so one agent owns the rank).
- M4 Yesterday's ads, daily 9 AM. M5 The week on Google Ads and its bills, Mondays 9 AM.
- Still running as automations it will take over: `sms_lifecycle_loops`, `round_gap_loop`,
  `campaigns_auto`, `order_loyalty_pushes`, `friday_marketing_loop`, `marketing_strategist`,
  `loyalty_pool_tuner`, `pos_poster_autopilot`, `pos_pairing_tuner`, the ads optimizer.

## 8b. Cart closer (coffee cart bookings on WhatsApp)
Born 23 Dec 2026 (Ammar: "The objective is to make sure they close deal", "they should be better realtime"). Kit: `cart-closer/birth-kit.md`. The chat agent itself lives in Office (`lib/cart-closing`).
- CC1 Learn from each chat, within 10 minutes of it closing, going quiet or getting a reply from the team. Starts at L2, ceiling L2 (customers read the result).
- CC2 Closing rate, Mondays 9 AM. Ceiling L3.

## 9. Ops coach (the area manager)
| Job | Today | Ceiling |
|---|---|---|
| O1 Records missed checklists, clock-ins, counts, reviews (no messages since 31 Dec 2026) | `ops_nudges` | L2 |
| O2 KPI pager | `ops_pulse` | L3 |
| O3 Weekly 4DX scoreboard | `ops_scoreboard` | L3 |
| O4 Ops intelligence | `ops_intelligence` | L2 |

## 10. Analyst (insights)
Born 23 Dec 2026 at L1 (`packages/agents/src/analyst/`, birth kit `docs/agents/analyst/birth-kit.md`).
- A1 Morning brief at 6 AM: yesterday's sales by outlet against a usual same weekday, and every agent's waiting cards. Ceiling L3.
- Later: answering questions about the numbers; folding the 9 AM Telegram messages in (the owner's call).

## 11. Kitchen planner (prep)
Born 23 Dec 2026 at L1 (`packages/agents/src/kitchen-planner/`, birth kit `docs/agents/kitchen-planner/birth-kit.md`).
- K1 Prep list per outlet, daily 7 AM. Ceiling L3.

## 12. Floor planner (service)
Born 23 Dec 2026 at L1 (`packages/agents/src/floor-planner/`, birth kit `docs/agents/floor-planner/birth-kit.md`).
- FP1 Serving times by outlet and channel, Mondays 9 AM. Ceiling L3.

## Not born at Celsius yet
Menu engineer, Food safety and quality, Facilities and devices, Payroll,
Customer care, Treasurer, Tax, Expansion, Legal and compliance. Each is born
only when a job proves out and the owner agrees.
