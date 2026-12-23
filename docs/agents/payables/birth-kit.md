# Payables: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). Numbers from a read-only scan of production, 1 Sep to 22 Dec 2026.
Code: `packages/agents/src/payables/`.

## 1 · Role charter

**Purpose.** Every supplier is paid once, the right amount, to the right
account, and every ringgit that left for ingredients has a bill behind it.

**What the data says today**
- Bills are paid by Maybank transfer, raised and paid in Office. 92% of paid bills
  are matched to a bank line, 722 of them to the cent.
- **Paid twice.** 5 bills have two bank transfers of the same amount linked to them
  (RM 1,426 extra). 7 more have a supplier bill number that also sits inside another
  paid bill (NYC Treats "1255" and "1255, 1258"; Blancoz "26-0945, 0938" and
  "26-0945, 0938a"), up to RM 2,200.
- **Warnings nobody reads.** Office flags suspect bills, but not one flag was ever
  dismissed: 131 bills marked "looks like another bill" were paid as they were; also
  19 paid to a different account than the supplier's (RM 9.8k) and 12 paid with no
  delivery received (RM 6.6k).
- **Due dates.** 109 of 118 open bills (RM 74k) have no due date: the date is set when
  payment is raised, not from supplier terms, so nothing can show as late. No
  supplier has payment terms.
- **Open bills.** 118 open, RM 81k; 59 of them (RM 33k) are over 90 days old. Yow Seng
  has 20 open since 1 Sep. Some are probably paid and never marked.
- **Money with no bill.** 38 ingredient payments out of the bank (RM 36k) have no bill
  linked, and 435 more (RM 413k) sit as "other" outflows with none.
- Staff claims are paid in a median of 4 days; nothing to fix there yet.

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| Which bills and payments to flag | Asking a supplier for money back, marking a bill paid, recording a missing bill | Paying, marking paid, changing a bill, writing to a supplier |

**Accountable person:** the finance person, with the owner.

## 2 · Jobs ledger

All start at L1. Money stays at L2 or below, always.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| P1 | **Paid twice**: a bill whose linked bank transfers add up to more than the bill; a supplier bill number inside two paid bills. One card per case, last 120 days; an answered case never comes back | daily 8 AM | Each case answered within a week; money asked back where it was paid twice | L2 to flag |
| P2 | **Paid over a warning**: yesterday's bills paid with an Office warning still open. "Looks like another bill" alone is counted, not listed (it fires on most repeat orders; P1 does the real check) | daily 8 AM | Fewer bills paid over a warning each month | L2 |
| P3 | **Bills still open**: paid at the bank but not marked; past their due date; older than 60 days by supplier; how many have no due date | Mondays 9 AM | Open bills over 60 days fall each week | L3 |
| P4 | **Payments with no bill**: last week's ingredient and delivery payments with no bill linked | Mondays 9 AM | Every ingredient payment has its bill within a week | L3 |

Not built yet, and why:
- **Lining up the payment run** (which bills to pay today, to whom, how much): needs
  payment terms per supplier first.
- **Bank detail changes**: Office doesn't record when a supplier's account changes.
  Needs an audit row on Supplier updates.
- **Price and quantity check of a bill against its order and delivery**: bills have
  no item lines, and receivings copy the order (Buyer kit § 1).

## 3 · How it works

- A bill's bank lines are the outgoing lines whose `apInvoiceId` is that bill.
  "Paid twice" needs two or more of them adding up to more than the bill (a split
  payment that adds up is fine).
- Bill numbers are split on commas and slashes, lower-cased, dashes and one trailing
  letter dropped ("0938a" is "0938"), and compared within the same supplier only.
- A bill's age is from its bill date; when that date is more than 180 days from when
  it was recorded (typos like 2012 or 2029), the recorded date is used.

## 4 · Data contract

**Reads:** `Invoice` (bills, flags), `BankStatementLine` (outgoing lines and their
bill), `Order` receivings count, `Supplier`, `Outlet`. **Writes:** its own cards only.
No new tables.

## 5 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards wait for a person; the first P1 cards are the 12 cases above |
| L2 | P3 and P4 post on their own once 4 weeks of cards held no wrong bill |
| Payment run | After payment terms are set per supplier, and only with the owners' go |

## 6 · What people need to do for it to work

1. Read each Office warning before paying, and dismiss it or stop the payment.
2. Set payment terms for each supplier, so every bill has a real due date.
3. Record the bill for every ingredient payment.
