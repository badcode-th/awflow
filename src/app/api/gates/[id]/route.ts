import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { gateDetail } from "@/server/views";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => gateDetail(await requireUser(), (await params).id));
