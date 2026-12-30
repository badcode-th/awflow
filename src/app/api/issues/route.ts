import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { listIssues } from "@/server/issues";

export const GET = handle(async (req) => listIssues(await requireUser(), new URL(req.url).searchParams.get("project") || null));
