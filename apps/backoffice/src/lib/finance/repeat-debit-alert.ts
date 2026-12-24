// Loads bank debits and runs the repeat-debit detector (see repeat-debits.ts),
// for the recon page and a daily Telegram alert to the owner.

import { prisma } from "@/lib/prisma";
import { sendMessage } from "@/lib/telegram";
import { findRepeatDebits, formatRepeatDebitAlert, REPEAT_WINDOW_DAYS, type RepeatDebit } from "./repeat-debits";
import type { CashCategory } from "@celsius/db";

// Outflows that can never be a supplier bill (same list ap-match.ts excludes).
const NON_SUPPLIER: CashCategory[] = [
  "PARTIMER", "EMPLOYEE_SALARY", "STATUTORY_PAYMENT", "TAX",
  "DIRECTORS_ALLOWANCE", "ADTD", "LOAN", "CAPITAL", "DIVIDEND",
  "BANK_FEE", "PETTY_CASH",
];

const DAY = 86_400_000;

export async function loadRepeatDebits(opts: { sinceDays?: number } = {}): Promise<RepeatDebit[]> {
  const sinceDays = opts.sinceDays ?? 120;
  // Look back an extra window so a repeat early in the period still finds its first payment.
  const since = new Date(Date.now() - (sinceDays + REPEAT_WINDOW_DAYS) * DAY);
  const [lines, credits] = await Promise.all([
    prisma.bankStatementLine.findMany({
      where: {
        direction: "DR", isInterCo: false, txnDate: { gte: since },
        OR: [{ category: null }, { category: { notIn: NON_SUPPLIER } }],
      },
      select: {
        id: true, txnDate: true, amount: true, description: true, reference: true, apInvoiceId: true,
        statement: { select: { accountName: true } },
      },
    }),
    // Money back from a payee (refund of an overpayment) settles a repeat.
    prisma.bankStatementLine.findMany({
      where: { direction: "CR", isInterCo: false, txnDate: { gte: since } },
      select: { id: true, txnDate: true, amount: true, description: true },
    }),
  ]);
  const invIds = [...new Set(lines.map((l) => l.apInvoiceId).filter((x): x is string => !!x))];
  const invNumbers = new Map(
    (await prisma.invoice.findMany({ where: { id: { in: invIds } }, select: { id: true, invoiceNumber: true } }))
      .map((i) => [i.id, i.invoiceNumber]),
  );
  const cutoff = Date.now() - sinceDays * DAY;
  return findRepeatDebits(
    lines.map((l) => ({
      id: l.id, txnDate: l.txnDate, amount: Number(l.amount), description: l.description ?? "",
      reference: l.reference, apInvoiceId: l.apInvoiceId, account: l.statement?.accountName ?? null,
      apInvoiceNumber: l.apInvoiceId ? invNumbers.get(l.apInvoiceId) ?? null : null,
    })),
    { credits: credits.map((c) => ({ id: c.id, txnDate: c.txnDate, amount: Number(c.amount), description: c.description ?? "" })) },
  ).filter((r) => new Date(r.second.date).getTime() >= cutoff - DAY);
}

/**
 * Daily: alert the owner about repeats whose SECOND payment landed in the last
 * `days` days, so each pair is reported once, while the money is still easy
 * to get back. Best-effort; never throws to the cron.
 */
export async function runRepeatDebitAlert(days = 2): Promise<{ found: number; delivered: boolean }> {
  const since = Date.now() - days * DAY;
  const fresh = (await loadRepeatDebits({ sinceDays: days + 1 })).filter((r) => !r.refunded && new Date(r.second.date).getTime() >= since);
  let delivered = false;
  const chatId = parseInt(process.env.TELEGRAM_OWNER_CHAT_ID ?? "", 10);
  if (fresh.length > 0 && !Number.isNaN(chatId)) {
    try {
      delivered = (await sendMessage(chatId, formatRepeatDebitAlert(fresh))).ok;
    } catch (e) {
      console.error("[repeat-debit-alert] telegram send failed", e);
    }
  }
  return { found: fresh.length, delivered };
}
