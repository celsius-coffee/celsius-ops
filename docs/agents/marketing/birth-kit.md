# Marketing: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "add also the
marketing agent for 1. sms 2. local ranking 3. google ads"; "start fresh"). Numbers
from a read-only scan of production, 1 Sep to 22 Dec 2026. Role key `growth`.
Code: `packages/agents/src/marketing/`.

## 1 · Role charter

**Purpose.** Every ringgit spent on texts and ads brings customers back, and the
outlets are found on Google Maps by people nearby. Nothing that stops working goes
unnoticed for more than a day.

**What the data says today**
- **Texts stopped for 18 days and nobody was told.** From 4 to 22 Dec the provider
  (SMS123) refused all 4,027 marketing texts ("content not whitelisted"). Switched to
  SMS Niaga on 22 Dec; 278 accepted on 23 Dec, none refused. "Sent" means the
  provider accepted a text, not that it reached the phone.
- **Only win-back clearly pays.** Over Jul to Nov, about 1 extra customer came back
  per 100 texts; people with 2 to 9 past orders about 3 per 100, one-order people
  about 0.5. Roughly RM 2,128 for 21,276 texts. 2,222 of 12,004 texted members have
  no consent date.
- **Local rank fell.** "cafe shah alam" was top 3 on 88% of the map on 28 Sep and
  0% on 14 Dec. Nilai barely shows; IOI Mall has no Google profile. Scans run every
  week; nobody reads them.
- **Google Ads:** RM 15,114 spent 1 Sep to 21 Dec, 3 live campaigns at about RM 5,085
  a month. All ads stopped from 6 to 29 Oct, cause unknown. The ads autopilot
  changes budgets on its own and tells nobody; at least RM 1,366 went on search terms
  that bring no customers.

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| What to flag and how loud | Pausing a loop, changing an offer, moving or cutting an ad budget, excluding search terms, a Google profile fix | Sending a text, changing a budget, paying a bill, anything published |

**Accountable person:** the owner, until a marketing lead is named.

## 2 · Jobs ledger

All start at L1. It reads only; anything sent to customers stays at L2 or below.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| M1 | **Today's texts**: the loop rounds prepared today, sent and refused by loop; a card only when 20% or more were refused (20 tried or more) or texts are stuck unsent | daily 11 AM | A refusing provider is named the same day it starts | L3 |
| M2 | **What the texts brought back**: rounds measured in the last 4 weeks by loop, share who came back when texted against the holdout, extra customers per 100, the least it cost (RM 0.10 a text); a loop with no lift (holdout of 100 or more) is named | Mondays 9 AM | Every loop shows its lift and cost; a loop with no lift is named | L3 |
| M3 | **Google Maps rank**: last month's average rank and share of the map seen per outlet, against the month before; flags a slip of 2 places or 10 points (was Reputation's RP3) | the 1st, 9 AM | Rank held or better at each outlet | L3 |
| M4 | **Yesterday's ads**: a card when a live campaign had no impressions, spend was 1.5× its usual (median of 28 days) and RM 50 over, the ads numbers are over 36 hours old, or a budget was changed (and by whom) | daily 9 AM | A campaign that stops showing is named the next morning; every budget change is seen by a person | L3 |
| M5 | **The week on Google Ads**: spend, clicks, conversions and cost per conversion by campaign against the week before; Google bills from the last 4 months not marked paid in Office | Mondays 9 AM | Every Google bill marked paid within its month | L3 |

Planned, not built: consent gaps (texted members with no consent date), wasted
search terms, and the Google profile checklist for IOI Mall and Nilai.

## 3 · Data contract

**Reads:** `loop_rounds`, `loop_assignments`, `app_settings` (`sms_provider`,
`loops_paused`), `GeoGridScan`, `ads_campaign`, `ads_metric_daily`,
`ads_budget_change`, `ads_sync_log`, `ads_invoice`, `ads_payment`, `Outlet`.
**Writes:** its own cards only. No new tables.

Known gap: a holdout member texted by another loop is never marked converted, so
a loop's holdout can read low. M2 compares each loop with its own holdout only.

## 4 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards wait for the owner |
| L2 | M2, M3 and M5 post on their own after 4 weeks with no wrong number |
| Recommending budget moves | Once M4 and M5 have run 4 weeks; the change itself stays with a person |

## 5 · What people need to do for it to work

1. Send a test text from Office (Loyalty › Engage › Test) to prove SMS Niaga delivers.
2. Mark each Google Ads bill paid in Office (Ads › Payments) when it is paid.
3. Decide whether the ads autopilot keeps changing budgets on its own.
