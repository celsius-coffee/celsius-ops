// What the Suppliers page says about each supplier. Pure, so it can be tested.
export type SupplierFacts = {
  name: string; code: string; location: string; phone: string; email: string; status: string;
  leadTimeDays: number; deliveryDays: string[]; paymentTerms: string;
  bankName: string | null; bankAccountNumber: string | null;
  depositPercent: number | null; depositTermsDays: number | null;
  products: { name: string }[];
};

export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** What is still missing before we can order from them and pay them. */
export function missingDetails(s: SupplierFacts): string[] {
  if (s.status !== "ACTIVE") return [];
  const out: string[] = [];
  if (!s.phone.trim()) out.push("No phone");
  if (!s.bankAccountNumber?.trim()) out.push("No bank account");
  if (!s.products.length) out.push("No price list");
  if (!s.email.trim()) out.push("No email");
  return out;
}

/** Bank name and the last four digits only; the whole number shows on Edit. */
export function bankShort(s: Pick<SupplierFacts, "bankName" | "bankAccountNumber">): string {
  const digits = (s.bankAccountNumber ?? "").replace(/\D/g, "");
  const ends = digits.length > 4 ? `ends ${digits.slice(-4)}` : "";
  return [s.bankName?.trim(), ends].filter(Boolean).join(", ");
}

/** "No bank account, no email" */
export const missingText = (s: SupplierFacts): string => missingDetails(s).map((m, i) => (i ? m.replace(/^N/, "n") : m)).join(", ");

export function deliversText(s: Pick<SupplierFacts, "deliveryDays" | "leadTimeDays">): string {
  const days = WEEKDAYS.filter((d) => s.deliveryDays.some((x) => d.toLowerCase().startsWith(x.trim().toLowerCase().slice(0, 3)) && x.trim()));
  const wait = `${s.leadTimeDays} ${s.leadTimeDays === 1 ? "day" : "days"} after ordering`;
  if (!days.length) return wait;
  return days.length === 7 ? "Every day" : days.map((d) => d.slice(0, 3)).join(", ");
}

export function wePayText(s: Pick<SupplierFacts, "paymentTerms" | "depositPercent" | "depositTermsDays">): string {
  const deposit = s.depositPercent ? `${s.depositPercent}% deposit${s.depositTermsDays ? `, the rest in ${s.depositTermsDays} days` : ""}` : "";
  return [s.paymentTerms.trim(), deposit].filter(Boolean).join(". ");
}

export function matchesSupplier(s: SupplierFacts, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if ([s.name, s.code, s.location, s.email].join(" ").toLowerCase().includes(q)) return true;
  const digits = q.replace(/\D/g, "").replace(/^(60|0)/, "");
  if (digits.length >= 3 && s.phone.replace(/\D/g, "").includes(digits)) return true;
  return s.products.some((p) => p.name.toLowerCase().includes(q));
}
