import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function Home() {
  const cookieStore = await cookies();
  const session = cookieStore.get("celsius-session");

  if (!session?.value) {
    redirect("/login");
  }

  // Office opens on Today, on a phone as on a computer (owner, 30 Dec 2026:
  // "office main page should be today").
  redirect("/dashboard");
}
