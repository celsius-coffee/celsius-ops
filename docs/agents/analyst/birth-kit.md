# Analyst: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). Code: `packages/agents/src/analyst/`.

## 1 · Role charter

**Purpose.** The owner starts the day with one short read: how yesterday went at each
outlet against a normal day, and what is waiting on a person.

**What the data says today**
- Morning messages are scattered: up to 3 separate Telegram messages at 9 AM (sales
  briefing, procurement advisor, purchasing flags), up to 6 on a Monday, plus about 20
  WhatsApp nudges to staff and managers through the morning.
- The overview agent (`celsius_overview`) ran 451 times and never sent anything.
- The sales briefing was logged on only 16 of 113 days.
- "Till not opened" and "items off menu" fire 3 times every morning at 8 AM, which looks
  like a standing false alarm.
- Nilai and IOI Mall have no sales on file after August.

**Decision rights:** reads and reports only. It never changes a number or sends a
message outside Office.

**Accountable person:** the owner.

## 2 · Jobs ledger

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| A1 | **Morning brief**, one card: yesterday's net sales, orders and spend per order by outlet, against the median of the same weekday over the 4 weeks before (15% off is called out); an outlet with no sales is named; then each agent's waiting cards, urgent ones first | daily 6 AM | Every number matches Office's sales page; no outlet missing | L3 |

Not built yet: answering questions about the numbers in a chat (needs the agent
room), and folding the 9 AM Telegram messages into the brief. That last one is the
owner's call: once the brief has run for two weeks without a wrong number, the
separate Telegram messages can be switched off.

## 3 · How it works

- Sales are Office's unified net sales (till, Grab, app, QR), the same source as the
  Forecaster and Roster.
- "Usual" is the median of the 4 same weekdays before, counting only days with sales,
  and needs at least 2 of them.
- "Waiting" counts open agent cards (not held, not expired) by agent; urgent means a
  red card.

## 4 · Data contract

**Reads:** net sales from Office, `agent_proposal` (open cards). **Writes:** its own
card only. No new tables.

## 5 · Path

| Step | Gate |
|---|---|
| L1 (now) | The card waits in the Inbox |
| L3 | After two weeks with no wrong number; then the owner decides about Telegram |
