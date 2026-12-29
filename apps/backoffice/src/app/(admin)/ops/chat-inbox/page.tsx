import InboxPanel from "./_InboxPanel";

// Staff WhatsApp conversations. The Reminders and Instructions tabs were
// removed on 29 Dec 2026: neither was ever used (0 records since June).
export default function OpsWorkspacePage() {
  return (
    <div className="px-4 pt-6 pb-10 md:px-8">
      <div className="mb-4">
        <h1 className="text-2xl font-semibold leading-[30px] tracking-[-0.01em] text-text">What happened</h1>
        <p className="mt-0.5 text-sm text-text-2">Conversations with staff on WhatsApp.</p>
      </div>
      <InboxPanel />
    </div>
  );
}
