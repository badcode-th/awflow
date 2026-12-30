import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as login } from "@/app/api/auth/login/route";
import { GET as getAudit } from "@/app/api/audit/route";
import { GET as getUsers, POST as createUser } from "@/app/api/users/route";
import { PATCH as patchUser } from "@/app/api/users/[id]/route";
import { hashPassword, startSession } from "@/server/auth";
import { sql } from "@/server/db";

const req = (method: string, url: string, body?: unknown) => new Request(`http://localhost${url}`, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
const read = async (r: Response) => ({ status: r.status, body: await r.json() });

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines cascade");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('admin','admin','Admin',$1,true),('person','person','Person',$2,false)", [await hashPassword("admin-password"), await hashPassword("person-password")]);
});

test("ผู้ดูแลสร้าง ปิดบัญชี และดู audit ได้โดยไม่เก็บความลับ", async () => {
  await startSession("admin");
  const created = await read(await createUser(req("POST", "/api/users", { username: "new", name: "New", password: "new-password", isAdmin: true }), {}));
  expect(created.status).toBe(200);
  const users = await read(await getUsers(req("GET", "/api/users"), {}));
  expect(users.body.items.some((x: { username: string; isAdmin: boolean }) => x.username === "new" && x.isAdmin)).toBe(true);
  const disabled = await read(await patchUser(req("PATCH", "/api/users/person", { disabled: true }), { params: Promise.resolve({ id: "person" }) }));
  expect(disabled.body.machines).toBe(0);
  const denied = await read(await login(req("POST", "/api/auth/login", { username: "person", password: "person-password" }), {}));
  expect([denied.status, denied.body.error]).toEqual([403, "บัญชีนี้ถูกปิด ติดต่อผู้ดูแลระบบ"]);
  const disabledAudit = await sql<{ detail: { reason?: string }; target: string }>("select detail,target from audit_log where action='login_failed' order by id desc limit 1");
  expect(disabledAudit[0]).toMatchObject({ target: "person", detail: { reason: "disabled" } });
  const audit = await read(await getAudit(req("GET", "/api/audit?limit=100"), {}));
  expect(audit.status).toBe(200);
  expect(JSON.stringify(audit.body)).not.toContain("password");
});

test("ผู้ใช้ทั่วไปเข้า users และ audit ไม่ได้", async () => {
  await startSession("person");
  expect((await read(await getUsers(req("GET", "/api/users"), {}))).status).toBe(403);
  expect((await read(await getAudit(req("GET", "/api/audit"), {}))).status).toBe(403);
});
