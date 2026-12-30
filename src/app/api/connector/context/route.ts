import { machineContext } from "@/server/context-repos";
import { handle } from "@/server/http";
import { requireMachine } from "@/server/machine";

export const GET = handle(async (req) => ({ repos: await machineContext((await requireMachine(req)).id) }));
