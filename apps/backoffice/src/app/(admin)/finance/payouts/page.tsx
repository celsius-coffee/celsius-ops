import { redirect } from "next/navigation";

// Revenue Monster payouts: the daily sync never stored one (June to December
// 2026), so the page was always empty. Removed 29 Dec 2026.
export default function FinancePayoutsPage() {
  redirect("/finance/stripe-settlements");
}
