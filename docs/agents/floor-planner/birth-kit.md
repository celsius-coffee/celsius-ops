# Floor planner: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"; "add all the agents"). Code: `packages/agents/src/floor-planner/`.

## 1 · Role charter

**Purpose.** Customers get their order quickly however they order: at the counter, at
a QR table, on the app or through Grab.

**What the data says today** (Sep to Dec 2026)
- Orders per month at CC001 about 2,800 to 3,700; CC002 2,100 to 3,100; CC003 1,700 to
  3,000. Counter dine-in and takeaway are most of it; QR table ordering is falling
  (CC003 420 in September, 93 so far in December).
- Median wait and share over 10 minutes: counter dine-in 7.8 to 9.6 min (41-49%),
  takeaway 7.4 to 8.0 min (41%), QR table 9.8 to 12.6 min (49-61%), app pickup 6.4 to
  8.4 min (30-44%), Grab 9.8 to 12.8 min (49-63%).
- Lunch (12 to 2 PM) is no slower than the rest of the day.
- 1,701 app and QR orders show as failed (RM 57k) against 7,301 completed; the reason
  was not checked.
- Times depend on staff tapping "served" or "ready", so a late tap reads as slow
  service. There is no per-item kitchen timing.
- No queue or table booking: a coffee bar has no waitlist to run, so this agent
  reads service times rather than seating.

**Decision rights:** reads and reports. Staffing changes go through Roster and the
outlet manager.

**Accountable person:** the area manager.

## 2 · Jobs ledger

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| FP1 | **Serving times**: last week by outlet and channel (counter dine-in, takeaway, QR table, app pickup), median minutes and share over 10, lunch apart; channels with half or more over 10 called out; failed app and QR orders by outlet | Mondays 9 AM | Share within 10 minutes rises month on month | L3 |

Not built yet: Grab timing (it lives in the Grab feed, not in Office's order tables),
and a reason for failed orders.

## 3 · Data contract

**Reads:** `pos_orders` (created, served or ready), `orders` (app and QR: created,
ready or completed, status), `Outlet`. **Writes:** its own cards only. No new tables.

## 4 · What people need to do for it to work

1. Tap "served" or "ready" when the order goes out, not later.
