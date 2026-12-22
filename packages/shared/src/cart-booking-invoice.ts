/**
 * Celsius Coffee Sdn. Bhd. coffee-cart quotation / invoice PDF.
 * pdf-lib only, so order + backoffice can both render the same document.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { CART_PAYMENT_TERMS, type CartPaymentMode } from "./cart-booking-pricing";

export type CartInvoiceKind = "quotation" | "deposit_receipt" | "paid_invoice";

export interface CartInvoiceInput {
  kind: CartInvoiceKind;
  invoiceNumber: string;
  bookingRef: string;
  customerName: string;
  phone: string;
  eventDate: string;
  eventTime: string;
  venueAddress: string;
  cupSize: string;
  cups: number;
  perCupRm: number;
  drinksRm: number;
  eventChargeRm: number;
  brandingRm?: number;
  discountRm?: number;
  totalRm: number;
  amountDueNowRm: number;
  amountPaidRm: number;
  remainingBalanceRm: number;
  paymentMode: CartPaymentMode | "balance";
  packageNotes?: string | null;
  issuedAt?: Date;
}

const A4: [number, number] = [595.28, 841.89];
const MX = 48;
const TERRACOTTA = rgb(0xc2 / 255, 0x45 / 255, 0x2d / 255);
const DARK = rgb(0.11, 0.11, 0.11);
const GRAY = rgb(0.42, 0.42, 0.42);
const RULE = rgb(0.85, 0.85, 0.85);
const BAND = rgb(0.965, 0.945, 0.933);

function money(n: number): string {
  return `RM ${n.toFixed(2)}`;
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [""];
}

function titleFor(kind: CartInvoiceKind): string {
  if (kind === "paid_invoice") return "TAX INVOICE / RECEIPT";
  if (kind === "deposit_receipt") return "DEPOSIT RECEIPT";
  return "QUOTATION / INVOICE";
}

export async function buildCartInvoicePdf(input: CartInvoiceInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage(A4);
  const width = page.getWidth();
  let y = 800;

  const text = (
    s: string,
    x: number,
    size: number,
    f: PDFFont = font,
    color = DARK,
    target: PDFPage = page,
  ) => target.drawText(s, { x, y, size, font: f, color });

  page.drawRectangle({ x: 0, y: 812, width, height: 30, color: TERRACOTTA });
  page.drawText("CELSIUS COFFEE", {
    x: MX,
    y: 822,
    size: 11,
    font: bold,
    color: rgb(1, 1, 1),
  });

  y = 788;
  text("Celsius Coffee Sdn. Bhd.", MX, 16, bold);
  y -= 16;
  text("Coffee cart & catering", MX, 10, font, GRAY);
  y -= 13;
  text("celsiuscoffee.com  ·  WhatsApp +60 11-5459 5369", MX, 10, font, GRAY);
  y -= 13;
  text("barista@celsiuscoffee.com", MX, 10, font, GRAY);
  y -= 22;
  text(titleFor(input.kind), MX, 14, bold, TERRACOTTA);
  y -= 18;
  text(`Invoice no. ${input.invoiceNumber}`, MX, 10, font, GRAY);
  y -= 13;
  text(`Booking ref ${input.bookingRef}`, MX, 10, font, GRAY);
  const issued = (input.issuedAt ?? new Date()).toLocaleDateString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  text(`Date ${issued}`, width - MX - 120, 10, font, GRAY);
  y -= 16;
  page.drawLine({ start: { x: MX, y }, end: { x: width - MX, y }, thickness: 1, color: RULE });
  y -= 22;

  const left = [
    ["Customer", input.customerName],
    ["Phone", input.phone.startsWith("+") ? input.phone : `+${input.phone}`],
    ["Event date", input.eventDate],
    ["Event time", input.eventTime],
  ];
  for (const [label, value] of left) {
    text(label, MX, 9, bold, GRAY);
    text(value, MX + 90, 10, font, DARK);
    y -= 15;
  }
  text("Venue", MX, 9, bold, GRAY);
  const venueLines = wrap(input.venueAddress, font, 10, width - MX - 90 - MX);
  for (const line of venueLines) {
    text(line, MX + 90, 10);
    y -= 13;
  }
  if (input.packageNotes?.trim()) {
    y -= 4;
    text("Notes", MX, 9, bold, GRAY);
    const noteLines = wrap(input.packageNotes.trim(), font, 10, width - MX - 90 - MX);
    for (const line of noteLines) {
      text(line, MX + 90, 10);
      y -= 13;
    }
  }

  y -= 12;
  page.drawRectangle({ x: MX, y: y - 6, width: width - MX * 2, height: 20, color: BAND });
  text("Item", MX + 8, 9, bold, GRAY);
  text("Amount", width - MX - 70, 9, bold, GRAY);
  y -= 24;

  const sizeLabel = input.cupSize === "13oz" ? "13 oz" : "7 oz";
  const rows: Array<[string, string]> = [
    [
      `${input.cups} cups (${sizeLabel}) at ${money(input.perCupRm)}/cup`,
      money(input.drinksRm),
    ],
    ["Event charge", money(input.eventChargeRm)],
  ];
  if ((input.brandingRm ?? 0) > 0) {
    rows.push(["Custom cart and cup branding", money(input.brandingRm ?? 0)]);
  }
  if ((input.discountRm ?? 0) > 0) {
    rows.push(["Closing discount", `-${money(input.discountRm ?? 0)}`]);
  }
  for (const [label, amount] of rows) {
    text(label, MX + 8, 10);
    text(amount, width - MX - 70, 10);
    y -= 16;
  }
  page.drawLine({ start: { x: MX, y: y + 8 }, end: { x: width - MX, y: y + 8 }, thickness: 1, color: RULE });
  y -= 8;
  text("Total", MX + 8, 11, bold);
  text(money(input.totalRm), width - MX - 70, 11, bold);
  y -= 20;

  const dueLabel =
    input.kind === "paid_invoice"
      ? "Amount paid"
      : input.paymentMode === "full_payment"
        ? "Amount due now (full payment)"
        : input.kind === "deposit_receipt"
          ? "Deposit received"
          : "Amount due now";
  const dueAmount =
    input.kind === "paid_invoice" ? input.amountPaidRm || input.totalRm : input.amountDueNowRm;
  text(dueLabel, MX + 8, 10, bold);
  text(money(dueAmount), width - MX - 70, 10, bold);
  y -= 16;
  const remaining = input.kind === "paid_invoice" ? 0 : input.remainingBalanceRm;
  text("Remaining balance", MX + 8, 10);
  text(money(remaining), width - MX - 70, 10);
  y -= 28;

  text("Payment terms", MX, 10, bold);
  y -= 14;
  const terms = wrap(CART_PAYMENT_TERMS, font, 9, width - MX * 2);
  for (const line of terms) {
    text(line, MX, 9, font, GRAY);
    y -= 12;
  }
  if (input.paymentMode === "deposit" && input.kind !== "paid_invoice") {
    y -= 4;
    text("Full balance payment is due 1 week (7 days) before the event.", MX, 9, font, GRAY);
    y -= 12;
  }
  if (input.paymentMode === "full_payment" && input.kind !== "paid_invoice") {
    y -= 4;
    text("This event is within 7 days, so full payment is required upfront.", MX, 9, font, GRAY);
    y -= 12;
  }

  y -= 18;
  text("Thank you for booking Celsius Coffee.", MX, 9, font, GRAY);

  return doc.save();
}

export function cartInvoiceFilename(invoiceNumber: string, kind: CartInvoiceKind): string {
  const safe = invoiceNumber.replace(/[^A-Za-z0-9._-]/g, "_");
  if (kind === "paid_invoice") return `${safe}-paid.pdf`;
  if (kind === "deposit_receipt") return `${safe}-deposit.pdf`;
  return `${safe}.pdf`;
}
