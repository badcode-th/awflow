import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { status } from "@/server/views";

export const GET = handle(async () => status(await requireUser()));
