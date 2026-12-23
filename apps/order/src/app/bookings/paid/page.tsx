import { CART_PAID_PAGE_COPY, readCartBookingPaidPage } from "@/lib/cart-bookings";

export default async function BookingPaidPage({
  searchParams,
}: {
  searchParams: Promise<{ session_id?: string | string[] }>;
}) {
  const params = await searchParams;
  const raw = params.session_id;
  const sessionId = Array.isArray(raw) ? raw[0] : raw;
  const state = await readCartBookingPaidPage(sessionId);
  const copy = CART_PAID_PAGE_COPY[state];

  return (
    <main style={{ fontFamily: "sans-serif", maxWidth: 480, margin: "4rem auto", padding: "0 1.25rem" }}>
      <h1>{copy.title}</h1>
      <p>{copy.body}</p>
    </main>
  );
}
