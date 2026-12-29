// ⌘K's agents and suppliers. Pure, so it can be tested.
type Hit = { label: string; href: string; crumb: string };

/** Agents already at work, by name; each opens its chat. */
export const agentRooms = (roles: readonly { key: string; name: string; birth?: unknown }[], needle: string): Hit[] =>
  roles.filter((r) => r.birth && r.name.toLowerCase().includes(needle.trim().toLowerCase())).slice(0, 4)
    .map((r) => ({ label: r.name, href: `/chats/${r.key}`, crumb: "Agent" }));

export const supplierHits = (suppliers: readonly { id: string; name: string; status: string }[], needle: string): Hit[] => {
  const q = needle.trim().toLowerCase();
  return q.length < 2 ? [] : suppliers.filter((s) => s.status === "ACTIVE" && s.name.toLowerCase().includes(q)).slice(0, 5)
    .map((s) => ({ label: s.name, href: `/inventory/suppliers?open=${encodeURIComponent(s.id)}`, crumb: "Supplier" }));
};
