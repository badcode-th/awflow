import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { history } from "@/server/views";

export const GET = handle(async () => history(await requireUser()));
