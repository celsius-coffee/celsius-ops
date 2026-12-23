# Roster: birth kit (Celsius, 23 Dec 2026)

Written fresh from Celsius's own data and code (Ammar, 23 Dec 2026: "start
fresh"). Numbers from a read-only scan of production, 1 Sep to 22 Dec 2026.
Code: `packages/agents/src/roster/`.

## 1 · Role charter

**Purpose.** The right people on every shift, known in advance, paid for the hours
they really worked, with labour in line with sales.

**What the data says today**
- **Rosters come late.** Rosters are created around Monday 00:00 of their own week; at
  most 12 of 66 weekly rosters were ever out before their week began, and 174
  unpublishes hit 54 of them. On 23 Dec no roster existed for the week of 28 Dec.
- **No-shows and lateness.** 141 no-shows in 2,432 shifts (5.8%); 374 of 2,261
  clock-ins more than 10 minutes late (17%), median 23 minutes. CC002 is the latest
  (59 late in November).
- **Hours nobody decided.** 462 of 2,366 clock-outs were closed by the system, so
  those hours are estimates. 630 clock-ins have no final decision (234 in December).
  32 overtime requests are still pending; all overtime is filed after the shift.
- **Labour against sales.** Scheduled hours per RM 1,000 of net sales: CC001 14 to 17,
  CC002 16 to 20, CC003 20 to 25 and rising (24.9 in December).
- Open shifts and swaps are never used (0 open shifts ever, 1 swap asked).
- Nilai and IOI Mall sales stop on file in August, so their labour can't be read
  against sales.

**Decision rights**

| Decides alone | Recommends (a person decides) | Never decides |
|---|---|---|
| What to flag about rosters and attendance | Publishing a roster, approving hours and overtime, a word with someone often late | Publishing, approving hours, changing pay, disciplining anyone |

**Accountable person:** each outlet manager, with the area manager.

## 2 · Jobs ledger

All start at L1. Pay and people stay with a person.

| # | Job | When (MYT) | Acceptance criterion | Ceiling |
|---|---|---|---|---|
| R1 | **Next week's roster**: outlets with no roster or only a draft for next week | Thursdays and Saturdays 10 AM | Every roster published by Friday | L3 |
| R2 | **Yesterday's attendance**: no-shows (a shift, no clock-in, no approved leave), late over 10 minutes, clock-ins with no shift, clock-outs the system closed | daily 9 AM | No-shows and late clock-ins fall month on month | L3 |
| R3 | **Before pay**: clock-ins over 2 days old with no decision, by outlet; overtime waiting, by person | Mondays 10 AM | Nothing undecided at payroll | L2 |
| R4 | **Labour against sales**: last week's hours worked per RM 1,000 of net sales, against each outlet's own median of the 8 weeks before; 15% over is flagged | Mondays 9 AM | Each flag explained or acted on | L3 |

Not built yet: drafting the roster from the Forecaster's forecast (the schedule
generator already drafts from templates; it moves under Roster once the forecast is
scored for a month), and the overtime approval itself (pay, so a person).

## 3 · How it works

- A shift counts when its roster is published. A person with two shifts in a day is
  checked once, on the first.
- Late is the first clock-in of the day against the first shift's start.
- Hours are clock-in to clock-out (or the approved hours when set), rejected clock-ins out.
- Sales are Office's unified net sales (till, Grab, app, QR), the same as the Forecaster's.

## 4 · Data contract

**Reads:** `hr_schedules`, `hr_schedule_shifts`, `hr_attendance_logs`,
`hr_leave_requests`, `hr_overtime_requests`, `User` (names), `Outlet`, and net sales
from Office. **Writes:** its own cards only. No new tables.

## 5 · Path

| Step | Gate |
|---|---|
| L1 (now) | Cards wait for the manager |
| L2 | R1, R2 and R4 post on their own after 4 weeks with no wrong name on a card |
| Drafting | The schedule generator joins Roster, drafting from the forecast, a manager publishing |

## 6 · What people need to do for it to work

1. Publish next week's roster by Friday, and stop unpublishing it mid-week.
2. Clock out at the end of every shift.
3. Approve or correct clock-ins and overtime every week.
4. Get Nilai's and IOI Mall's sales flowing again.
