import { redirect } from "next/navigation";

// The birthday reward customers get is set on each tier (Tiers) and granted by
// /api/cron/grant-birthday. This page saved a setting nothing read (29 Dec 2026).
export default function LoyaltyBirthdayPage() {
  redirect("/loyalty/tiers");
}
