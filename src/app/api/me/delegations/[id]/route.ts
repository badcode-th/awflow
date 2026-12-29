import { requireUser } from "@/server/auth";
import { endDelegation } from "@/server/delegations";
import { handle } from "@/server/http";

export const DELETE = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => endDelegation(await requireUser(), (await params).id));
