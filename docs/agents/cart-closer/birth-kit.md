# Cart closer: birth kit (Celsius, 23 Dec 2026)

Ammar, 23 Dec 2026: "The objective is to make sure they close deal. That is the
north star", and "As an agent, they should be better realtime".
Code: `packages/agents/src/cart-closer/`; the chat agent is
`apps/backoffice/src/lib/cart-closing/`; the model that reads chats is
`apps/backoffice/src/lib/agents/cart-coach.ts`.

## 1 · Role charter

**Purpose.** Every coffee cart enquiry on WhatsApp that can end in a paid booking does.

**North star.** The share of enquiries that end in a payment (deposit or in full).

| Decides alone | Waits for the owner | Never |
|---|---|---|
| How to talk: tone, wording, answering questions, handling worries | Any new fact about the service, menu, area, dates, payment or terms | A price, a discount, a change to a term, step or approved message |

**Accountable person:** the owner.

## 2 · Jobs ledger

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| CC1 | **Learn from each chat** that was paid, went quiet for 6 hours, or got a reply from the team (20 minutes after they finish) | every 10 minutes, only when there is one | No lesson carries a price, a discount, a promise or a customer's own words; few lessons undone | L2, starts at L2 (Ammar agreed on 23 Dec 2026 that tone lessons apply without asking) |
| CC2 | **Closing rate**: last 4 weeks against the 4 before, step by step, and where most stop | Mondays 9 AM | Every number ties to the chats and bookings | L3 |

Within a chat, the agent adapts from its prompt ("Read the customer and adapt").

## 3 · How a lesson is kept

Customers write part of what it learns from, so the gates are code, not the model:

1. **Dropped:** amounts, discounts, anything free, links, contacts, promises, certification, customers' names or words, changes to the agent's rules.
2. **Waits on a card:** new facts, and anything near price, deposit, terms or scarcity.
3. **Evidence:** a lesson from customers' behaviour is used once two different customers show it. A reply our team typed counts at once.
4. **Used:** at most 15 at a time, added under the agent's own rules, which win. The checks run again each time they are read.
5. **Undo:** one button on `/agents/cart-closer`. A removed lesson is not learned again.

Setting CC1 to L1 (AppConfig `agents:levels`) sends every lesson to the owner first.

## 4 · Data contract

**Reads:** `CartBookingThread`, `CartBooking`, `WhatsAppMessage`, `User` (owner and admin numbers, to leave them out). Contacts are hidden before the model reads a chat.
**Writes:** AppConfig `cart-closer:lessons` and its own cards. No new tables.
Test chats (`/test`) never count.

## 5 · What it cannot tell yet

- With few enquiries the closing rate moves by chance; the card says so under 20.
- A customer who went quiet may have been busy. That is why one chat is not enough.
