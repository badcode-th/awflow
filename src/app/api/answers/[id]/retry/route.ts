import { requireUser } from "@/server/auth";
import { retryAnswer } from "@/server/questions";
import { handle } from "@/server/http";

export const POST = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  await retryAnswer((await params).id, await requireUser());
});
