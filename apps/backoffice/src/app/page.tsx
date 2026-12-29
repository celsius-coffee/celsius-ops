import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function Home() {
  const cookieStore = await cookies();
  const session = cookieStore.get("celsius-session");

  if (!session?.value) {
    redirect("/login");
  }

  // On a phone the office opens on Chats, as Gosamē's does (owner, 30 Dec 2026).
  const phone = /Mobi|iPhone|Android.*Mobile/i.test((await headers()).get("user-agent") ?? "");
  redirect(phone ? "/chats" : "/dashboard");
}
