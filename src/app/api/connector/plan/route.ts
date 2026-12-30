import { sql } from "@/server/db";
import { handle } from "@/server/http";
import { requireMachine } from "@/server/machine";

export const GET = handle(async (req) => {
  const m = await requireMachine(req);
  const [p] = await sql<{ plan: { on: string[] } | null }>("select plan from projects where id=$1", [m.project_id]);
  return { on: p?.plan?.on ?? null };
});
