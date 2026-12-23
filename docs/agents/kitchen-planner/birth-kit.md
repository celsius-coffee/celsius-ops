# Kitchen planner: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"; "add all the agents"). Code: `packages/agents/src/kitchen-planner/`.

## 1 · Role charter

**Purpose.** Each outlet's kitchen starts the day knowing how much of each in-house
item to make, so nothing runs out at lunch and nothing is binned at close.

**What the data says today**
- 14 items are made in-house, each with a recipe and batch yield in Office: nasi
  lemak, two sambals, curry paste, bolognese, lamb sauce, grilled chicken and more.
  13 of them are on the menu.
- Prep is not logged anywhere: no batch or production record. These items are
  counted 18 to 23 times each, the last on 30 Nov, and 4 of them show up as waste.
- No recipe has a prep time (`prepMinutes` blank on all 14).
- A coffee chain's kitchen is small and its bar has no prep to plan, so this agent
  is narrower than a full-kitchen planner: one list a day per outlet.

**Decision rights:** writes a list. The kitchen lead decides what to make. It never
changes a recipe or stock.

**Accountable person:** each outlet's kitchen lead.

## 2 · Jobs ledger

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| K1 | **Prep list** per outlet: each in-house item's usual use on this weekday (median of the same weekday over the last 4 weeks, from the menu recipes and what sold), in whole batches of its recipe, with minutes once prep times are set | daily 7 AM | Fewer prep items run out or binned; the lead changes few lines | L3 |

Not built yet: a prep log (needs a "made" tap), and using the Forecaster's forecast
instead of the usual weekday once its tables are live and it has a month's score.

## 3 · How it works

- Recipe use is the consumption engine's own figure for each day, in shadow: the
  same source the Stock controller uses.
- Units: grams and kilos, millilitres and litres convert; any other unit shows the
  use with no batch count.

## 4 · Data contract

**Reads:** `ProductRecipe`, `Product`, `Outlet`, recipe use from Office
(`lib/agents/stock-reads.ts`). **Writes:** its own cards only. No new tables.

## 5 · What people need to do for it to work

1. Set the prep time on each of the 14 recipes.
2. Count prep items when counting stock, so the list can take off what is on hand.
