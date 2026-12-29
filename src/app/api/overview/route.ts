import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { overview } from "@/server/views";

export const GET = handle(async (req) => overview(await requireUser(), new URL(req.url).searchParams.get("project")));
