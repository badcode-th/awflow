import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { moveWorkMachine } from "@/server/works";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => moveWorkMachine((await params).id, await requireUser()));
