import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { gateItems } from "@/server/views";

export const GET = handle(async () => gateItems(await requireUser()));
