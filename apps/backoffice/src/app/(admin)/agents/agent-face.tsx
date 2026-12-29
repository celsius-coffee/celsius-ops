import {
  Bike, Boxes, CalendarRange, ChartColumn, ChefHat, ClipboardCheck, BookOpenCheck, Footprints, Megaphone,
  Receipt, ShoppingBasket, Sparkles, Star, TrendingUp, UserRound, type LucideIcon,
} from "lucide-react";
import type { RoleKey } from "@celsius/agents/src/roles";

// Each agent's square tile: its own sign, in its team's chart colour (Gosamē's
// agent-colour rule: a team shares one hue, the Agents Leader alone is ink).
// Always square, so an agent is never mistaken for a person. A role not born
// yet is grey.
const LOOK: Record<RoleKey, { icon: LucideIcon; hue: number }> = {
  "agents-leader": { icon: Sparkles, hue: 0 },
  forecaster: { icon: TrendingUp, hue: 2 },
  analyst: { icon: ChartColumn, hue: 2 },
  "kitchen-planner": { icon: ChefHat, hue: 4 },
  "stock-controller": { icon: Boxes, hue: 4 },
  buyer: { icon: ShoppingBasket, hue: 4 },
  "floor-planner": { icon: Footprints, hue: 1 },
  reputation: { icon: Star, hue: 1 },
  growth: { icon: Megaphone, hue: 1 },
  "cart-closer": { icon: Bike, hue: 1 },
  talent: { icon: UserRound, hue: 5 },
  roster: { icon: CalendarRange, hue: 5 },
  payables: { icon: Receipt, hue: 3 },
  controller: { icon: BookOpenCheck, hue: 3 },
  "ops-coach": { icon: ClipboardCheck, hue: 6 },
};

export function AgentFace({ agentKey, size, born = true, dim }: { agentKey: string; size: number; born?: boolean; dim?: boolean }) {
  const look = LOOK[agentKey as RoleKey] ?? { icon: Sparkles, hue: 0 };
  const Icon = look.icon;
  const hue = `var(--c${look.hue})`;
  const style = !born
    ? { background: "var(--sunken)", color: "var(--text-3)" }
    : look.hue === 0
      ? { background: "var(--ink)", color: "var(--on-ink)" }
      : { background: `color-mix(in srgb, ${hue} 18%, var(--surface))`, color: `color-mix(in srgb, ${hue} 75%, var(--text))` };
  return (
    <span aria-hidden style={{ ...style, width: size, height: size, borderRadius: size >= 40 ? 10 : 7 }} className={`flex shrink-0 items-center justify-center ${dim ? "opacity-50 grayscale" : ""}`}>
      <Icon style={{ width: Math.round(size * 0.52), height: Math.round(size * 0.52) }} strokeWidth={2} />
    </span>
  );
}
