import { requireUser } from "@/server/auth";
import { body, handle } from "@/server/http";
import { setAutofix, setIntake } from "@/server/issues";

type Ctx = { params: Promise<{ id: string }> };
export const POST = handle(async (_req, { params }: Ctx) => setIntake((await params).id, await requireUser(), true));
export const DELETE = handle(async (_req, { params }: Ctx) => setIntake((await params).id, await requireUser(), false));
export const PATCH = handle(async (req, { params }: Ctx) => setAutofix((await params).id, await requireUser(), (await body<{ autofix?: unknown }>(req)).autofix === true));
