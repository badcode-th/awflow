import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { questionDetail } from "@/server/questions";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => questionDetail(await requireUser(), (await params).id));
