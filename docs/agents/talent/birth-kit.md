# Talent: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). Numbers from a read-only scan of production, 1 Sep to 22 Dec 2026.
Code: `packages/agents/src/talent/`.

## 1 · Role charter

**Purpose.** Every person who joins is set up properly, confirmed or let go on time
in writing, and leaves with their records closed right.

**What the data says today**
- 54 active people: 24 full-time, 26 part-time, 4 contract. 67 joined and 28 left in
  2026; leavers' median tenure is 111 days, and about a third leave within 90 days.
- **Onboarding** has 14 steps in Office. 15 completions ever, for 3 people, the last
  on 26 Aug. Of the 15 people who joined since 1 Sep, none has a step done.
- **Probation**: no review was ever written. Only 5 of 24 full-timers have a
  probation end date; 2 ended in the window with no review.
- **Leavers**: 10 people were switched off with no last day recorded, so final pay,
  leave and EPF can't close on a date.
- No hiring data: Indeed tables are empty and there is no applicant table. Hiring
  stays outside Office for now.
- Office already switches leavers off on their last day and reminds about expiring
  certificates; those stay as they are.

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| Which records to flag | Finishing onboarding, a probation review, recording a last day, renewing a certificate | Confirming, extending or ending anyone's job; pay; discipline |

**Accountable person:** HR, with each outlet manager.

## 2 · Jobs ledger

All start at L1, and anything about a person's job stays with a person.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| T1 | **Onboarding**: joiners in the last 60 days with steps not done | Mondays 9 AM | Every joiner fully onboarded within 30 days | L3 |
| T2 | **Probation**: reviews due within 21 days or already late; full-timers who joined in the last year with no probation end date | Mondays 9 AM | Every probation confirmed or extended in writing before it ends | L2 |
| T3 | **Leavers with no last day**: switched off in the last 180 days with no end date | Mondays 9 AM | Every leaver has a last day | L3 |
| T4 | **Certificates** expired or expiring in 30 days (food handler, typhoid) | Mondays 9 AM | None expired at a health inspection | L3 |

Not built yet: hiring (no data in Office), answering staff HR questions (the HR
assistant already does, and moves under Talent when it is scored).

## 3 · Data contract

**Reads:** `hr_employee_profiles`, `hr_onboarding_templates`,
`hr_onboarding_progress`, `hr_probation_reviews`, `hr_certifications`, `User`
(names, status). **Writes:** its own cards only. No new tables.

## 4 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards wait for HR |
| L2 | T1, T3 and T4 post on their own after 4 weeks with no wrong name |

## 5 · What people need to do for it to work

1. Tick onboarding steps in Office as they're done.
2. Set a probation end date for every full-timer, and write the review before it ends.
3. Record the last day when someone leaves.
