"use client";

// An agent's square tile: its own icon on its own chart colour. A supplier's is
// neutral, so people and companies outside never read as an agent.
import {
  BarChart3, Bot, CalendarDays, ChefHat, ClipboardCheck, Clock, Coffee, Megaphone, Package, Receipt, Scale, ShoppingBag, Star, Store, TrendingUp, UserCog,
} from "lucide-react";

const FACE: Record<string, { icon: typeof Bot; bg: string }> = {
  "agents-leader": { icon: Bot, bg: "var(--ink)" },
  forecaster: { icon: TrendingUp, bg: "var(--c2)" },
  buyer: { icon: ShoppingBag, bg: "var(--c1)" },
  "stock-controller": { icon: Package, bg: "var(--c6)" },
  roster: { icon: CalendarDays, bg: "var(--c5)" },
  talent: { icon: UserCog, bg: "var(--c2)" },
  controller: { icon: Scale, bg: "var(--c3)" },
  payables: { icon: Receipt, bg: "var(--c3)" },
  reputation: { icon: Star, bg: "var(--c4)" },
  growth: { icon: Megaphone, bg: "var(--c1)" },
  "cart-closer": { icon: Coffee, bg: "var(--c4)" },
  "ops-coach": { icon: ClipboardCheck, bg: "var(--c6)" },
  analyst: { icon: BarChart3, bg: "var(--c2)" },
  "kitchen-planner": { icon: ChefHat, bg: "var(--c5)" },
  "floor-planner": { icon: Clock, bg: "var(--c3)" },
};

export function AgentFace({ agent, size = 52 }: { agent: string; size?: number }) {
  const f = FACE[agent] ?? FACE["agents-leader"];
  const Icon = f.icon;
  const tone = f.bg === "var(--ink)" ? "text-on-ink" : "text-on-brand";
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-ctl ${tone}`} style={{ width: size, height: size, background: f.bg }}>
      <Icon style={{ width: size / 2, height: size / 2 }} strokeWidth={1.8} />
    </span>
  );
}

export function SupplierFace({ size = 52 }: { size?: number }) {
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-ctl bg-sunken text-text-2" style={{ width: size, height: size }}>
      <Store style={{ width: size / 2, height: size / 2 }} strokeWidth={1.8} />
    </span>
  );
}
