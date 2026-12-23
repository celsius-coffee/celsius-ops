"use client";

import { useEffect, useState } from "react";
import { whenMyt } from "./team";

// What the Cart closer has learned from its chats, on its own page: each
// lesson in use with Undo, the ones it has seen once and is still watching,
// and the removed ones with Use again.

type Lesson = { id: string; when: string; tip: string; why: string; status: "watching" | "active" | "waiting" | "removed"; by: string | null; chats: number; fromTeam: boolean; at: string };

export function CartLessons() {
  const [lessons, setLessons] = useState<Lesson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [n, setN] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/agents/cart-lessons")
      .then(async (r) => { if (!r.ok) throw new Error(); return ((await r.json()) as { lessons: Lesson[] }).lessons; })
      .then((l) => { if (live) { setLessons(l); setError(null); } })
      .catch(() => { if (live) setError("Could not load what it has learned."); });
    return () => { live = false; };
  }, [n]);

  const press = async (id: string, action: "undo" | "use") => {
    setBusy(id);
    const r = await fetch("/api/agents/cart-lessons", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) }).catch(() => null);
    const body = (await r?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(null);
    if (!r?.ok) { setError(body?.error ?? "That didn't go through. Try again."); return; }
    setN((x) => x + 1);
  };

  const group = (status: Lesson["status"]) => (lessons ?? []).filter((l) => l.status === status);
  const list = (title: string, items: Lesson[], action?: "undo" | "use") => items.length > 0 && (
    <div>
      <h3 className="mb-1 text-xs font-medium text-text-3">{title}</h3>
      <ul className="divide-y divide-line rounded-card border border-line bg-surface">
        {items.map((l) => (
          <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="text-sm">
              <p className="font-semibold text-text">{l.when}</p>
              <p className="mt-0.5 text-text-2">{l.tip}</p>
              <p className="mt-1 text-xs text-text-3">
                {l.why} · {l.fromTeam ? "learned from your team's reply" : `seen with ${l.chats} customer${l.chats === 1 ? "" : "s"}`} · {whenMyt(l.at)}{l.by ? ` · ${l.by}` : ""}
              </p>
            </div>
            {action && (
              <button disabled={busy !== null} onClick={() => void press(l.id, action)}
                className="min-h-9 shrink-0 rounded-ctl border border-line-2 bg-surface px-3 text-sm text-text hover:bg-sunken disabled:opacity-50">
                {busy === l.id ? "Working…" : action === "undo" ? "Undo" : "Use again"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <section>
      <h2 className="mb-2 text-sm font-semibold text-text">What it has learned</h2>
      {error && <p className="mb-2 text-sm text-danger-text">{error}</p>}
      {!lessons && !error && <p className="text-sm text-text-3">Loading…</p>}
      {lessons && lessons.length === 0 && <p className="text-sm text-text-2">Nothing yet. It learns when a chat ends in a payment, goes quiet, or gets a reply from your team.</p>}
      <div className="space-y-4">
        {list("In use", group("active"), "undo")}
        {list("Seen once, not used yet", group("watching"), "undo")}
        {list("Removed", group("removed"), "use")}
      </div>
    </section>
  );
}
