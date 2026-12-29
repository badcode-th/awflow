import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { questionItems } from "@/server/questions";

export const GET = handle(async () => questionItems(await requireUser()));
