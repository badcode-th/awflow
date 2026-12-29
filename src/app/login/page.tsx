import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { Blocked, pageUser } from "@/server/page-user";
import { sql } from "@/server/db";

export default async function LoginPage() {
  const u = await pageUser();
  if (u === "blocked") return <Blocked />;
  if (u) redirect("/");
  const [{ n }] = await sql<{ n: number }>("select count(*)::int as n from users");
  return <LoginForm first={n === 0} />;
}
