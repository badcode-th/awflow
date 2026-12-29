import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { workDetail } from "@/server/views";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => workDetail(await requireUser(), (await params).id));
