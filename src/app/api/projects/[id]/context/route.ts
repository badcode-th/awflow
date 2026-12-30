import { requireMember, requireProjectAdmin, requireUser } from "@/server/auth";
import { changeContextRepo, contextRepos } from "@/server/context-repos";
import { body, handle } from "@/server/http";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_req, { params }: Ctx) => {
  const id = (await params).id;
  await requireMember(id, await requireUser());
  return contextRepos(id);
});

/** เพิ่ม แก้ หรือลบทีละ repo สองคนแก้พร้อมกันจะได้ไม่ทับกัน */
export const PATCH = handle(async (req, { params }: Ctx) => {
  const u = await requireUser(), id = (await params).id;
  await requireProjectAdmin(id, u);
  const b = await body<{ name?: unknown; repo?: unknown }>(req);
  return changeContextRepo(u, id, b.name ?? null, b.repo ?? null);
});
