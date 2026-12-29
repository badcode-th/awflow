import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/login-form";
import { currentUser } from "@/server/auth";
import { sql } from "@/server/db";

export const metadata: Metadata = { title: "เข้าสู่ระบบ" };

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  const [{ n }] = await sql<{ n: number }>("select count(*)::int as n from users");
  return <LoginForm first={n === 0} />;
}
