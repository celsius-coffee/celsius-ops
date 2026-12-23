# Reputation: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). Numbers from a read-only scan of production, 1 Sep to 22 Dec 2026.
Code: `packages/agents/src/reputation/`.

## 1 · Role charter

**Purpose.** Every customer who writes about Celsius on Google gets an answer, bad
reviews first, and the outlets are found on Google Maps near them.

**What the data says today**
- Ratings: CC001 4.7, CC002 4.7, CC003 4.7 (4.8 on 1 Sep), Nilai 4.5. IOI Mall is not
  connected to Google.
- New reviews are slowing: 59 in September, 16 in October, 15 in November, 11 so far
  in December across the four outlets.
- 1 to 3 star share of new reviews: CC001 about 16%, CC002 29%, CC003 24%.
- **Bad reviews go unanswered.** Office drafts a reply to each one: 24 since 1 Sep,
  none posted (58 pending all time).
- Good reviews get a reply on their own (4-5 stars, daily at noon).
- **Reviews removed.** The count fell overnight: CC001 by 126 on 6 Oct, CC003 by 78 on
  13 Oct. Nobody looked into why.
- What good reviews ask for is picked out (23 points, all still open).
- Google Maps rank (December, average where found, share of map seen): CC001 8.3
  (33%), CC002 8.0 (38%), CC003 13.1 (37%), Nilai 18.3 (8%).

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| Which reviews and changes to flag | Posting a reply to a bad review, a recovery voucher, a fix from a complaint | Posting a reply to a bad review; anything sent to a customer |

**Accountable person:** each outlet manager for replies; the owner for rank.

## 2 · Jobs ledger

All start at L1. Anything published stays at L2 or below.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| RP1 | **Bad reviews with no reply**: 1 to 3 star reviews from the last 60 days whose drafted reply is still pending, worst first | daily 10 AM | Every bad review answered within 2 days | L2 (published) |
| RP2 | **The week on Google**: by outlet, rating against a week before, new reviews, share of recent reviews answered, days the count fell by 5 or more, what good reviews asked for | Mondays 9 AM | Each count drop and rating fall looked into | L3 |
| RP3 | **Google Maps rank**: last month's average rank and share of the map seen, against the month before; flags a slip of 2 places or 10 points of the map | the 1st, 9 AM | Rank held or better at each outlet | L3 |

The replies to good reviews stay as Office's own job (on for 4-5 stars).

## 3 · Data contract

**Reads:** `ReviewReplyDraft`, `ReviewDailySnapshot`, `ReviewImprovementFlag`,
`GeoGridScan`, `Outlet`. **Writes:** its own cards only. No new tables.

## 4 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards wait for the outlet manager |
| L2 | RP2 and RP3 post on their own after 4 weeks |
| Posting bad-review replies | Stays with a person: each draft is read and posted with one tap |

## 5 · What people need to do for it to work

1. Read and post (or edit) each drafted reply to a bad review within 2 days.
2. Connect IOI Mall's Google profile.
