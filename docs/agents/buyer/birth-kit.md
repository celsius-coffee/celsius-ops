# Buyer: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). The numbers below come from a read-only scan of production,
1 Sep to 22 Dec 2026. The code is `packages/agents/src/buyer/`.

## 1 · Role charter

**Purpose.** Every ringgit spent on suppliers buys what was ordered, at the
right price, and arrives where it was meant to go, with a record at each step.

**What the data says today**
- Ingredient buying moved off purchase orders in October. Ingredient POs: 201 in
  September, 7 in October, 29 in November, 20 in December. Ingredient payment
  requests: 5, 31, 150, 98 (RM 181k). Most buying now has no order and no item lines.
- Every PO was made by hand on the create page. The procurement loop's own drafting
  sits behind `PROCUREMENT_EXEC_AUTO_ORDER` and has drafted nothing; the supplier
  chat and both verifiers are off.
- Every PO has a sent time; none has a confirmation, so whether a supplier accepted
  an order is never recorded.
- 179 POs (RM 119k) are still "awaiting delivery", many from September.
- Receivings copy the ordered quantity: 96% of lines match the order exactly, so
  "complete" reads 100% for 14 of the top 15 suppliers. It means nothing until
  receivers type what actually came.
- About RM 145k of ingredient bills sit on orders with no receiving, so bill,
  order and delivery can't be matched.
- 53 active suppliers. Delivery days set for 13; minimum order and payment terms for none.
- 75% of ingredient spend is single-source (Brioche from Aryzta, Matcha from JG
  Pacific, Chicken Chop from KLFC, Fries from BGS, and more).
- No price history is kept and no price list was updated in the window. Order lines
  show real rises (several Yow Seng items on 14 Dec, up 40% to 300%) and typing slips
  (a sandwich box at RM 0.55, then RM 620).

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| Which orders, prices and suppliers to flag | Chasing a supplier, another quote, a second supplier | Placing, sending or paying an order; receiving goods |

**Accountable person:** the purchasing person (today Ariff), with the owner.

## 2 · Jobs ledger

All start at L1: every card waits for a person. Ceilings are where a job can go
once its checks hold.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| B1 | **Deliveries not received**: orders past their delivery day with nothing received; the last 7 days one by one, older ones as a backlog to receive or cancel | daily 10 AM | Every order due is received or explained within 7 days; the backlog falls each week | L3 |
| B2 | **Price watch** from the order lines: rises of 10% or more, an item up twice in 90 days (ask another supplier), and prices 5× off the last (a typing or unit slip, checked before payment) | Mondays 9 AM | Every slip is fixed before the bill is paid; every second rise gets a quote | L3 to flag |
| B3 | **Short deliveries**: lines received 10% or more short, worth RM 50 or more | daily 7 PM | A credit note or the rest is asked for each | L3 to flag |
| B4 | **Supplier scorecard**: on time (first receiving on or before the delivery day), complete (by value), orders never received; second month below target is called out | the 1st, 9 AM | Ties to the orders and receivings | L3 |
| B5 | **One supplier only**: items bought for RM 1,000 or more in 90 days from one supplier, with no other listed | the 1st, 9 AM | Every big item has a second supplier listed within a quarter | L3 to flag |
| B6 | **Ask the supplier**: one ready message per supplier for its WhatsApp group on 019-785 1512, about late orders that were sent, have no bill and no word in the group; goes out only when an owner or admin presses Send | daily 10 AM | Every message sent was approved by a person and named the right orders and group | L1 |
| B7 | **Suggest orders**: one draft PO per supplier and outlet for items at or below their reorder point, counted in the last 8 days and bought in the last 90, from the supplier and in the pack last bought. Refreshes its own untouched drafts; never adds one beside a person's draft; a deleted suggestion stays away 3 days | daily 8 AM | No order goes to a supplier unapproved; most suggestions are approved with few changes | L1 |
| B8 | **Read the supplier groups**: each group with something new is read with its whole history (how the supplier orders, cut-offs, delivery days, what went wrong before), then kept as where it stands: each open order asked, confirmed, changed, on the way or a problem, and whether they wait on us. Drafts a professional reply when they do; lists orders typed in the group that Office doesn't have. B1 and B6 use it, so an order the supplier answered is not chased | every 30 min, 8 AM to 9 PM | Every claim points at a real message; every reply sent was approved by a person | L1 |

Not built yet, and why:
- **Order sending.** The Buyer suggests (B7), a named approver approves
  (`app_settings` `po_approvers`, packages/shared po-approval.ts), a person sends.
  019-785 1512 can send them too once an owner sets `supplier_groups.sendOrders`.
- **Supplier confirmation.** Nothing records it today. Needs the supplier chat on,
  or a "confirmed" tap.
- **Payment requests with no delivery.** The order–delivery–bill match belongs to
  Payables. PR #1297 makes a payment request wait for the outlet's receiving.

## 3 · How it works

- Code computes every number; the cards only show it. A card's facts are records
  (order numbers, suppliers, RM), never guesses.
- Targets: on time 90%, complete 95% (starting points; complete is not trusted
  until receivings stop copying the order).
- A rise is read against that supplier's previous price for the same item and pack.
- Checker: a card is held if it names an order, supplier or amount that isn't in the
  records it was built from.

## 4 · Data contract

**Reads:** `Order`, `OrderItem`, `Receiving`, `ReceivingItem`, `Supplier`,
`SupplierProduct`, `Invoice` (orders with bills). **Writes:** its own cards only
(`agent_proposal`). No new tables.

## 5 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards in /agents › Waiting on you; 4 weeks of B1 and B2 with no card found wrong |
| L2 | B1 and B2 post on their own, people see only what's flagged; the backlog is under 20 orders |
| L3 | Drafting moves in, once receivings are typed truthfully for 4 weeks |

## 6 · What people need to do for it to work

1. Receive every delivery in the app, with the quantity that actually came.
2. Put ingredient buying back on purchase orders, or give payment requests their item lines.
3. Set delivery days, minimum order and payment terms for each supplier.
