# Stock controller: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). The numbers come from a read-only scan of production, 1 Sep to
22 Dec 2026. The code is `packages/agents/src/stock-controller/`.

## 1 · Role charter

**Purpose.** Know what stock each outlet really has, and find what goes missing:
every count checked against the records, in RM, with the likeliest reason.

**What the data says today**
- The system's own stock (StockBalance) only goes up: sales don't take stock off it
  yet (the consumption engine runs in shadow; cutover is PR #1299). So a count's
  "expected" is always too high and its gaps mean little.
- Counts: CC003 counts almost daily; CC001 and CC002 have barely counted since
  September; IOI Mall and Nilai have never counted and have no par levels.
- All 64 finalised counts were finalised by staff, none by a manager. 0 of 1,265
  count gaps have a reason.
- CC001's net count shortfall went from +RM 508 in September to −RM 24k in November.
  Part of it is unit slips (Chicken Chop −808 kg, Fries −283 kg).
- Waste: about RM 2,300 in four months, all as "wastage", none with a photo;
  CC002 logged 74% of it.
- Transfers: all 40 in the window are still pending, none received (mostly CC001 to
  CC003, about RM 7.5k).
- Shelf life is set for 2 of 256 products, and no receiving line has a use-by date.

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| The gap and its likeliest reason, in RM | A recount, a recipe or unit fix, a waste or receiving correction | Changing stock, a count, or a recipe; naming a person as the cause |

**Accountable person:** the area manager, with the owner.

## 2 · Jobs ledger

All start at L1.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| S1 | **Count check**: each count against what should be there from the records (last count + received + transfers in − transfers out − losses − what the recipes say sales used), in RM, with the likeliest reason per item; unit slips kept apart | 9 AM, 1 PM, 5 PM, 9 PM, for counts of the last 3 days | The reason is accepted by the reviewing manager for most gaps; a red card when RM 500 or more is short | L3 under RM 50 a gap; L2 above |
| S2 | **Count discipline**: outlets with no full count in 35 days, counts done and finalised by one person, counts finalised by staff, counts waiting over 2 days for review, gaps with no reason | daily 10 AM | Every outlet has a full count each month, reviewed by a manager, with a second person | L3 |
| S3 | **Losses review**: last week's waste, breakage, expiry, spillage, theft and unrecorded use by outlet, the top 5 items, losses without a photo | Mondays 8 AM | Each top item gets an action | L3 |
| S4 | **Transfers not received**: transfers older than 2 days not received at the other end | daily 10 AM | Every transfer received within 2 days | L3 |
| S5 | **Use first**: deliveries whose use-by falls in the next 3 days, by outlet | daily 8 AM | Nothing binned past its date that was listed in time | L3 |

S5 has almost nothing to work with until use-by dates are recorded at receiving.

Not built yet: weekly food cost (recipe against actual), reserve levels (par
recalculation already runs weekly and stays as it is), moving stock between
outlets.

## 3 · How the count check works

- Units: counts are typed in packs and converted to base units with each pack's
  conversion; receivings and transfers the same way.
- Price: the cheapest active supplier price per base unit, the same costing the P&L uses.
- Recipe use: the consumption engine's own figure for each day between the two
  counts, computed in shadow (it writes nothing). At most 45 days.
- Reasons, in order: a billed delivery never received in the app (over); more left
  than the recipes say (over); short with no recipe using it; short with no waste
  recorded; short beyond the waste recorded; more used than ever came in. A gap
  where one figure is 20 times the other is a unit slip, listed apart and left
  out of the RM total.
- Items with no earlier count or no price are counted as "not checked".

## 4 · Data contract

**Reads:** `StockCount`, `StockCountItem`, `Receiving`, `ReceivingItem`,
`StockTransfer`, `StockTransferItem`, `StockAdjustment`, `Invoice`, `Outlet`, `User`
(role only), plus prices and recipe use from Office (`lib/agents/stock-reads.ts`).
**Writes:** its own cards only. No new tables.

## 5 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards in /agents › Waiting on you; 4 weeks with the reasons accepted |
| L2 | S1 gaps under RM 50 close on their own; S2 to S4 post on their own |
| L3 | After the consumption cutover (#1299), when recipe use and the system's stock agree |

## 6 · What people need to do for it to work

1. A full count at every outlet each month, with two people, reviewed by a manager (PR #1297).
2. A reason on every count line that is off.
3. Receive transfers at the other end, and deliveries with the real quantity.
4. A photo with every waste entry; use-by dates at receiving for fresh items.
