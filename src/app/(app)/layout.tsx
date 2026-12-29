import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { currentUser } from "@/server/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  if (!u) redirect("/login");
  return <Shell me={{ id: u.id, name: u.name, username: u.username, isAdmin: u.is_admin, isAuditor: !!u.is_auditor }}>{children}</Shell>;
}
