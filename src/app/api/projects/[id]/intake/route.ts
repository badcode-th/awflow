import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { setIntake } from "@/server/issues";

type Ctx = { params: Promise<{ id: string }> };
export const POST = handle(async (_req, { params }: Ctx) => setIntake((await params).id, await requireUser(), true));
export const DELETE = handle(async (_req, { params }: Ctx) => setIntake((await params).id, await requireUser(), false));
