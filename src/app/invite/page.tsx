import { InviteForm } from "@/components/invite-form";
import { Blocked, pageUser } from "@/server/page-user";

export default async function InvitePage() {
  const u = await pageUser();
  if (u === "blocked") return <Blocked />;
  return <InviteForm signedInAs={u ? u.name : null} />;
}
