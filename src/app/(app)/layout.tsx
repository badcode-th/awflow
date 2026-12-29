import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { Blocked, pageUser } from "@/server/page-user";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await pageUser();
  if (u === "blocked") return <Blocked />;
  if (!u) redirect("/login");
  return <Shell me={{ id: u.id, name: u.name, username: u.username, isAdmin: u.is_admin, isAuditor: !!u.is_auditor, mustSetupTotp: !!u.require_totp && !u.totp_enabled }}>{children}</Shell>;
}
