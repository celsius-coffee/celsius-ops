/**
 * Celsius Coffee Sdn. Bhd. coffee-cart quotation / invoice PDF.
 * pdf-lib only, so order + backoffice can both render the same document.
 *
 * Quotation layout follows Gosame UI document structure (paper ground, surface
 * cards, hairline borders, mono labels) with Celsius Coffee branding and logo.
 * Gosame quotation files are not in this repo.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { CART_QUOTATION_PAYMENT_TERMS } from "./cart-booking-copy";
import { CART_OAT_MILK_RM_PER_CUP, CART_PAYMENT_TERMS, type CartPaymentMode } from "./cart-booking-pricing";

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
  oatMilkCups?: number;
  oatMilkRm?: number;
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
const MX = 40;
const hex = (h: string) =>
  rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  bg: hex("#F3EEE4"),
  surface: hex("#FBF8F2"),
  sunken: hex("#EBE4D7"),
  line: hex("#E2D9C9"),
  text: hex("#1E1614"),
  text2: hex("#5C514B"),
  text3: hex("#6B5F57"),
  brand: hex("#C2452D"),
};
const TERRACOTTA = C.brand;
const DARK = C.text;
const GRAY = C.text2;
const RULE = C.line;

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
  return "QUOTATION";
}

function loadLogoBytes(): Uint8Array | null {
  const candidates = [
    join(process.cwd(), "public/images/celsius-logo-sm.jpg"),
    join(process.cwd(), "apps/order/public/images/celsius-logo-sm.jpg"),
    join(process.cwd(), "apps/backoffice/public/images/celsius-logo-sm.jpg"),
  ];
  for (const path of candidates) {
    try {
      return readFileSync(path);
    } catch {
      // try the next app public folder
    }
  }
  return null;
}

function card(page: PDFPage, x: number, yTop: number, w: number, h: number, fill = C.surface) {
  page.drawRectangle({
    x,
    y: yTop - h,
    width: w,
    height: h,
    color: fill,
    borderColor: C.line,
    borderWidth: 0.75,
  });
}

export async function buildCartInvoicePdf(input: CartInvoiceInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage(A4);
  page.drawRectangle({ x: 0, y: 0, width: A4[0], height: A4[1], color: C.bg });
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

  let logo: PDFImage | null = null;
  const logoBytes = loadLogoBytes();
  if (logoBytes) {
    try {
      logo = await doc.embedJpg(logoBytes);
    } catch {
      logo = null;
    }
  }

  if (logo) {
    const logoH = 42;
    const logoW = (logo.width / logo.height) * logoH;
    page.drawImage(logo, { x: MX, y: y - 8, width: logoW, height: logoH });
  } else {
    text("CELSIUS COFFEE", MX, 14, bold, TERRACOTTA);
  }

  const issued = (input.issuedAt ?? new Date()).toLocaleDateString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const title = titleFor(input.kind);
  page.drawText(title, {
    x: width - MX - bold.widthOfTextAtSize(title, 11),
    y: y + 18,
    size: 11,
    font: bold,
    color: TERRACOTTA,
  });
  page.drawText(input.invoiceNumber, {
    x: width - MX - bold.widthOfTextAtSize(input.invoiceNumber, 12),
    y: y,
    size: 12,
    font: bold,
    color: DARK,
  });
  page.drawText(issued, {
    x: width - MX - font.widthOfTextAtSize(issued, 9),
    y: y - 16,
    size: 9,
    font,
    color: GRAY,
  });

  y -= 56;
  text("Celsius Coffee Sdn. Bhd.", MX, 11, bold);
  y -= 13;
  text("Coffee cart  ·  celsiuscoffee.com  ·  WhatsApp +60 11-5459 5369", MX, 9, font, GRAY);
  y -= 12;
  text("barista@celsiuscoffee.com", MX, 9, font, GRAY);
  y -= 18;
  page.drawLine({ start: { x: MX, y }, end: { x: width - MX, y }, thickness: 0.75, color: RULE });
  y -= 16;

  const factsTop = y;
  const factsH = 118;
  card(page, MX, factsTop, width - MX * 2, factsH);
  y = factsTop - 18;
  const left = [
    ["Customer", input.customerName],
    ["Phone", input.phone.startsWith("+") ? input.phone : `+${input.phone}`],
    ["Event date", input.eventDate],
    ["Event time", input.eventTime],
    ["Venue", input.venueAddress || "Venue to be confirmed"],
  ];
  for (const [label, value] of left) {
    text(label, MX + 12, 8, bold, GRAY);
    const clipped = wrap(value, font, 10, width - MX * 2 - 110)[0] ?? value;
    text(clipped, MX + 100, 10, font, DARK);
    y -= 18;
  }

  y = factsTop - factsH - 16;
  if (input.packageNotes?.trim() && input.packageNotes.trim().toLowerCase() !== "none") {
    text("Package", MX, 8, bold, GRAY);
    y -= 13;
    for (const line of wrap(input.packageNotes.trim(), font, 10, width - MX * 2)) {
      text(line, MX, 10);
      y -= 13;
    }
    y -= 6;
  }

  const tableTop = y;
  const sizeLabel = input.cupSize === "13oz" ? "13 oz" : "7 oz";
  const rows: Array<[string, string]> = [
    [`${input.cups} cups, ${sizeLabel} at ${money(input.perCupRm)}/cup`, money(input.drinksRm)],
    ["Event setup", money(input.eventChargeRm)],
  ];
  if ((input.brandingRm ?? 0) > 0) {
    rows.push(["Custom cart and cup branding", money(input.brandingRm ?? 0)]);
  }
  if ((input.oatMilkRm ?? 0) > 0) {
    rows.push([
      `Oat milk, ${input.oatMilkCups} cups at ${money(CART_OAT_MILK_RM_PER_CUP)}/cup`,
      money(input.oatMilkRm ?? 0),
    ]);
  }
  if ((input.discountRm ?? 0) > 0) {
    rows.push(["Closing discount", `-${money(input.discountRm ?? 0)}`]);
  }
  const tableH = 28 + rows.length * 16 + 52;
  card(page, MX, tableTop, width - MX * 2, tableH);
  y = tableTop - 16;
  text("Item", MX + 12, 8, bold, GRAY);
  text("Amount", width - MX - 78, 8, bold, GRAY);
  y -= 18;
  for (const [label, amount] of rows) {
    text(label, MX + 12, 10);
    text(amount, width - MX - 78, 10);
    y -= 16;
  }
  page.drawLine({
    start: { x: MX + 12, y: y + 8 },
    end: { x: width - MX - 12, y: y + 8 },
    thickness: 0.75,
    color: RULE,
  });
  y -= 8;
  text("Total", MX + 12, 11, bold);
  text(money(input.totalRm), width - MX - 78, 11, bold);
  y -= 16;
  const dueLabel =
    input.kind === "paid_invoice"
      ? "Amount paid"
      : input.paymentMode === "full_payment"
        ? "Due now"
        : input.kind === "deposit_receipt"
          ? "Deposit received"
          : "Deposit due now";
  const dueAmount =
    input.kind === "paid_invoice" ? input.amountPaidRm || input.totalRm : input.amountDueNowRm;
  text(dueLabel, MX + 12, 10, bold);
  text(money(dueAmount), width - MX - 78, 10, bold);
  y -= 16;
  const remaining = input.kind === "paid_invoice" ? 0 : input.remainingBalanceRm;
  text("Balance", MX + 12, 10);
  text(money(remaining), width - MX - 78, 10);

  y = tableTop - tableH - 16;
  const termsTop = y;
  const termLines = [
    ...CART_QUOTATION_PAYMENT_TERMS.split("\n"),
    CART_PAYMENT_TERMS,
    input.paymentMode === "deposit" && input.kind !== "paid_invoice"
      ? "Full balance payment is due 1 week (7 days) before the event."
      : "",
    input.paymentMode === "full_payment" && input.kind !== "paid_invoice"
      ? "This event is within 7 days, so full payment is required upfront."
      : "",
  ].filter(Boolean);
  const termsH = 22 + termLines.length * 13;
  card(page, MX, termsTop, width - MX * 2, termsH, C.sunken);
  y = termsTop - 16;
  for (const line of termLines) {
    text(line, MX + 12, 9, line.startsWith("Terms") ? bold : font, line.startsWith("Terms") ? DARK : GRAY);
    y -= 13;
  }

  page.drawText("Thank you for booking Celsius Coffee.", {
    x: MX,
    y: 36,
    size: 9,
    font,
    color: GRAY,
  });
  page.drawText(`Booking ${input.bookingRef}`, {
    x: width - MX - font.widthOfTextAtSize(`Booking ${input.bookingRef}`, 8),
    y: 36,
    size: 8,
    font,
    color: GRAY,
  });

  return doc.save();
}

export function cartInvoiceFilename(invoiceNumber: string, kind: CartInvoiceKind): string {
  const safe = invoiceNumber.replace(/[^A-Za-z0-9._-]/g, "_");
  if (kind === "paid_invoice") return `${safe}-paid.pdf`;
  if (kind === "deposit_receipt") return `${safe}-deposit.pdf`;
  return `${safe}-quotation.pdf`;
}
