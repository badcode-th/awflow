import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { hashPassword, startSession } from "@/server/auth";
import { audit, verifyAudit } from "@/server/audit";
import { decide, ingest } from "@/server/core";
import { json, sql, tx } from "@/server/db";
import { expireAccounts } from "@/server/expiry";
import { requestContext } from "@/server/http";
import { gateItems } from "@/server/views";
import { forwardQuestion } from "@/server/questions";
import { handOverWork } from "@/server/works";

const req = (method: string, pathname: string, body?: unknown, active = false) => new Request(`http://localhost${pathname}`, { method, headers: body === undefined ? { ...(active ? { "x-awflow-active": "1" } : {}) } : { "content-type": "application/json", ...(active ? { "x-awflow-active": "1" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id = "missing") => ({ params: Promise.resolve({ id }) });
const snapshot = (o: { owner?: string | null; question?: boolean } = {}): WorkSnapshot => ({
  space: "default", dir: "block6", label: "Block 6 work", description: null, scope: null, lifecycle: "in-flight", completed: 1, planned: 2,
  currentStage: { slug: "functional-design", name: "Functional design" }, lastActivity: new Date().toISOString(), hasSession: false,
  owner: o.owner ?? null, openQuestions: [], issues: [], phases: [], events: [], units: [], trace: [], closed: [],
  docs: [{ path: "block6.md", name: "block6.md", stage: "functional-design", sha: "sha6", text: "body" }],
  gates: [{ kind: "stage", unit: null, context: null, key: "block6", stage: "functional-design", openedAt: new Date().toISOString(), round: 1, digest: "digest6", docs: [{ path: "block6.md", name: "block6.md", sha: "sha6" }] }],
  questions: o.question ? [{ key: "q6", type: "stage-question", stage: "functional-design", unit: null, askedAt: new Date().toISOString(), digest: "question6", context: null, items: [{ key: "answer", title: "Choose", body: "", multi: false, options: [{ value: "yes", label: "Yes" }] }] }] : [],
});

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines cascade");
  await sql("update org_settings set rules='[]',roles='[\"PO\",\"BA\",\"UX\",\"Tech Lead\",\"QA\"]',role_renames='{}',lock_owner=false,lock_roles=false,idle_minutes=null,confirm_password=false,idle_started_at=null,audit_chain_start_id=null,audit_chain_head_id=null,audit_chain_head_hash=null,expiry_checked_at=null");
  const password = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin,is_auditor) values ('admin','admin','Admin',$1,true,false),('auditor','auditor','Auditor',$1,false,true),('po','po','PO Person',$1,false,false),('tl','tl','TL Person',$1,false,false),('outsider','outsider','Outsider',$1,false,false)", [password]);
  await sql("insert into projects (id,name,rules) values ('p','Project One',$1)", [json([{ stage: "functional-design", requirements: [["Tech Lead"]] }])]);
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','po',false,$1),('p','tl',false,$2)", [json(["PO"]), json(["Tech Lead"])]);
});

test("auditor is rejected by every mutating user route discovered on disk", async () => {
  await startSession("auditor");
  const root = path.join(process.cwd(), "src/app/api");
  const files: string[] = [];
  const walk = (dir: string) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name === "route.ts") files.push(full); } };
  walk(root);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    if (!/export const (POST|PUT|PATCH|DELETE) = handle/.test(source) || !/requireUser|requireSystemAdmin/.test(source)) continue;
    const rel = path.relative(path.join(process.cwd(), "src"), file).replace(/\/route\.ts$/, "").replace(/\[id\]/g, "missing");
    const pathname = `/${rel.replace(/^app\//, "").replaceAll("\\", "/")}`;
    if (["/api/me", "/api/me/totp", "/api/me/test-mail", "/api/me/password", "/api/me/notices"].includes(pathname)) continue;
    const mod = await import(`../src/${path.relative(path.join(process.cwd(), "src"), file)}`);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) if (typeof mod[method] === "function" && source.includes(`export const ${method}`)) {
      const response = await mod[method](req(method, pathname, {}), ctx());
      expect(response.status, `${method} ${pathname}`).toBe(403);
    }
  }
});

test("handover keeps the earlier owner blocked", async () => {
  await sql("update projects set rules=$1", [json([{ stage: "functional-design", requirements: [["PO"]] }])]);
  await ingest("p", null, [snapshot({ owner: "po" })]);
  const [gate] = await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false });
  await handOverWork(gate.workId, { id: "admin", name: "Admin", username: "admin", is_admin: true }, "tl");
  expect((await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0].blocked).toBe("owner");
  expect((await sql<{ responsible_id: string }>("select responsible_id from works where id=$1", [gate.workId]))[0].responsible_id).toBe("tl");
});

test("forwarding cannot target a person outside the project", async () => {
  await ingest("p", null, [snapshot({ question: true })]);
  const [question] = await sql<{ id: string }>("select id from questions");
  await expect(forwardQuestion(question.id, { id: "po", name: "PO Person", username: "po", is_admin: false }, "outsider", null)).rejects.toMatchObject({ status: 400 });
});

test("audit verification catches edits and deletion, and parallel writers remain chained", async () => {
  await Promise.all(["a", "b"].map((name) => tx((q) => audit(q, { action: "login", topic: "login", actorName: name }))));
  expect((await verifyAudit()).ok).toBe(true);
  await sql("alter table audit_log disable trigger audit_log_immutable");
  const [row] = await sql<{ id: number }>("select id from audit_log where hash is not null and id >= (select audit_chain_start_id from org_settings where id=true) order by id limit 1");
  await sql("update audit_log set target='tampered' where id=$1", [row.id]);
  await sql("alter table audit_log enable trigger audit_log_immutable");
  expect((await verifyAudit()).ok).toBe(false);
  await sql("alter table audit_log disable trigger audit_log_immutable");
  await sql("delete from audit_log where id=$1", [row.id]);
  await sql("alter table audit_log enable trigger audit_log_immutable");
  expect((await verifyAudit()).ok).toBe(false);
});

test("polling does not keep an idle session alive, but an active request does", async () => {
  await startSession("po");
  await sql("update org_settings set idle_minutes=15,idle_started_at=now()-interval '1 day'");
  await sql("update sessions set last_seen_at=now()-interval '20 minutes'");
  await requestContext.run({ method: "GET", path: "/api/me", active: false }, async () => { const { currentUser } = await import("@/server/auth"); expect(await currentUser()).toBeNull(); });
  await startSession("po");
  await sql("update sessions set last_seen_at=now()-interval '2 minutes'");
  await requestContext.run({ method: "GET", path: "/api/me", active: true }, async () => { const { currentUser } = await import("@/server/auth"); expect(await currentUser()).not.toBeNull(); });
});

test("expiry disables the account, ends its session, revokes its machine, and preserves a half-approved audit trail", async () => {
  await sql("insert into machines (id,project_id,name,token_hash,created_by,owner_id,last_seen_at) values ('m6','p','m6','m6','admin','po',now())");
  await sql("update projects set rules=$1", [json([{ stage: "functional-design", requirements: [["PO"]] }])]);
  await ingest("p", "m6", [snapshot()]);
  await sql("update projects set owner_can_approve=true");
  const [gate] = await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false });
  await decide(gate.id, { id: "po", name: "PO Person", username: "po", is_admin: false }, { kind: "approve", digest: "digest6", note: null });
  await startSession("po");
  await sql("update users set expires_on=(now() at time zone 'Asia/Bangkok')::date-1 where id='po'");
  await sql("update org_settings set expiry_checked_at=now()-interval '2 minutes'");
  await expireAccounts();
  expect((await sql("select disabled_at from users where id='po'"))[0].disabled_at).not.toBeNull();
  expect(await sql("select 1 from sessions where user_id='po'")).toHaveLength(0);
  expect((await sql("select revoked_at from machines where id='m6'"))[0].revoked_at).not.toBeNull();
  expect((await sql("select status from deliveries"))[0]?.status).toBe("stale");
});

const call = async (file: string, method: "GET" | "POST" | "PATCH", id: string, body?: unknown) => {
  const mod = await import(/* @vite-ignore */ path.resolve("src/app/api", file, "route.ts")), r: Response = await mod[method](req(method, `/api/${file.replace("[id]", id)}`, body), ctx(id));
  return { status: r.status, body: await r.json() };
};
const day = (n: number) => new Date(Date.now() + 7 * 36e5 + n * 864e5).toISOString().slice(0, 10);

test("there is always an admin whose account does not expire", async () => {
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('admin2','admin2','Admin Two','x',true)");
  await startSession("admin");
  expect((await call("users/[id]", "PATCH", "admin2", { expiresOn: day(5) })).status).toBe(200);
  expect((await call("users/[id]", "PATCH", "admin", { expiresOn: day(5) })).status).toBe(409);
  await startSession("admin2");
  expect((await call("users/[id]", "PATCH", "admin", { disabled: true })).status).toBe(409);
  expect((await call("users/[id]", "PATCH", "admin", { isAdmin: false })).status).toBe(409);
  expect((await call("users/[id]", "PATCH", "admin2", { expiresOn: null })).status).toBe(200);
  expect((await call("users/[id]", "PATCH", "admin", { isAdmin: false })).status).toBe(200);
});
test("expiry dates are plain days, and the last day still works", async () => {
  await startSession("admin");
  await call("users/[id]", "PATCH", "po", { expiresOn: day(0) });
  expect((await call("users/[id]", "GET", "po")).body.expiresOn).toBe(day(0));
  await expireAccounts();
  expect((await sql("select disabled_at from users where id='po'"))[0].disabled_at).toBeNull();
  await sql("update users set expires_on=expires_on-1 where id='po'");
  await expireAccounts();
  expect((await call("users/[id]", "PATCH", "po", { disabled: false })).status).toBe(409);
  expect((await call("users/[id]", "PATCH", "po", { disabled: false, expiresOn: null })).status).toBe(200);
});
test("auditor opens documents of every project; an outsider does not", async () => {
  await startSession("auditor");
  expect((await call("projects/[id]/wiki", "GET", "p")).status).toBe(200);
  expect((await call("projects/[id]/wiki", "GET", "none")).status).toBe(404);
  await sql("insert into users (id,username,name,password_hash) values ('out','out','Out','x')");
  await startSession("out");
  expect((await call("projects/[id]/wiki", "GET", "p")).status).toBe(404);
});
test("approval asks for the password when the organisation says so", async () => {
  await sql("update projects set rules=$1", [json([{ stage: "functional-design", requirements: [["PO"]] }])]);
  await sql("update org_settings set confirm_password=true");
  await ingest("p", null, [snapshot()]);
  const [gate] = await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false });
  await startSession("po");
  const send = (password?: string) => call("gates/[id]/decide", "POST", gate.id, { kind: "approve", digest: "digest6", password });
  expect(await send()).toMatchObject({ status: 428, body: { code: "password" } });
  expect((await send("wrong-password")).status).toBe(403);
  expect(await sql("select 1 from decisions")).toHaveLength(0);
  expect((await send("password-12345")).status).toBe(200);
  expect(await sql("select 1 from decisions")).toHaveLength(1);
});
