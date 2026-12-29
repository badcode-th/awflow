import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { workDoc } from "@/server/views";

export const GET = handle(async (req, { params }: { params: Promise<{ id: string }> }) => workDoc(await requireUser(), (await params).id, new URL(req.url).searchParams.get("path") ?? ""));
