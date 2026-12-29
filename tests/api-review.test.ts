import { beforeEach, expect, test, vi } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as connectorPair } from "@/app/api/connector/pair/route";
import { POST as sync } from "@/app/api/connector/sync/route";
import { POST as retry } from "@/app/api/deliveries/[id]/retry/route";
import { POST as password } from "@/app/api/me/password/route";
import { DELETE as deleteMachine } from "@/app/api/machines/[id]/route";
import { PATCH as patchProject } from "@/app/api/projects/[id]/route";
import { POST as createPairCode } from "@/app/api/projects/[id]/pair/route";
import { PATCH as patchUser } from "@/app/api/users/[id]/route";
import { GET as getUser } from "@/app/api/users/[id]/route";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as auditPage } from "@/app/api/audit/route";
import { createSession, hashPassword, sha256, startSession } from "@/server/auth";
import { decide, ingest, jobsFor } from "@/server/core";
import { gateItems } from "@/server/views";
import { json, sql, tx } from "@/server/db";

const request = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => new Request(`http://localhost${path}`, {
  method, headers: body === undefined ? headers : { ...headers, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});
const result = async (r: Response) => ({ status: r.status, body: await r.json() });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
function snapshot(o: { dir?: string; stage?: string; key?: string; digest?: string; owner?: string | null; session?: boolean; at?: string } = {}): WorkSnapshot {
  const stage = o.stage ?? "functional-design", digest = o.digest ?? "d1", path = `aidlc/${o.dir ?? "a"}.md`;
  return {
    space: "default", dir: o.dir ?? "w1", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 1, planned: 2,
    currentStage: { slug: stage, name: stage }, lastActivity: o.at ?? "2026-12-29T01:00:00.000Z", hasSession: o.session ?? true,
    owner: o.owner ?? null, openQuestions: [], units: [], trace: [], issues: [], questions: [], closed: [], phases: [], events: [],
    docs: [{ path, name: "a.md", stage, sha: digest, text: digest }],
    gates: [{ kind: "stage", unit: null, context: null, key: o.key ?? "g1", stage, openedAt: "2026-12-29T01:00:00.000Z", round: 1, digest, docs: [{ path, name: "a.md", sha: digest }] }],
  };
}

async function session(id: string) { await startSession(id); }
async function seed() {
  const passwordHash = await hashPassword("password-12345");
  await sql(`insert into users (id,username,name,password_hash,is_admin) values
    ('admin','admin','Admin',$1,true),('po','po','PO Person',$1,false),('tl','tl','TL Person',$1,false),
    ('owner','owner','Owner Person',$1,false),('other','other','Other Person',$1,false)`, [passwordHash]);
  await sql("insert into projects (id,name) values ('p','Project One')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','po',false,$1),('p','tl',false,$2),('p','owner',true,$1),('p','other',false,$1)", [json(["PO"]), json(["Tech Lead"])]);
  await sql("insert into machines (id,project_id,name,token_hash,created_by,owner_id,last_seen_at) values ('m1','p','Old Machine',$1,'owner','owner',now())", [sha256("old-token")]);
}

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines cascade");
  await seed();
});

test("owner is blocked by machine and by name, can request changes, and opt-out allows approval", async () => {
  await ingest("p", "m1", [snapshot()]);
  await session("owner");
  const gate = (await gateItems({ id: "owner", name: "Owner Person", username: "owner", is_admin: false }))[0];
  expect((await result(await (await import("@/app/api/gates/[id]/decide/route")).POST(request("POST", `/api/gates/${gate.id}/decide`, { kind: "approve", digest: "d1" }), ctx(gate.id)))).body.code).toBe("owner");
  expect((await result(await (await import("@/app/api/gates/[id]/decide/route")).POST(request("POST", `/api/gates/${gate.id}/decide`, { kind: "change", digest: "d1", note: "แก้" }), ctx(gate.id)))).status).toBe(200);
  await sql("update deliveries set status='stale'");
  await sql("update machines set owner_id=null");
  await ingest("p", "m1", [snapshot({ dir: "name-work", key: "name-gate", owner: " tl person ", session: false })]);
  await sql("update works set session_machine_id=null where dir='name-work'");
  const named = (await gateItems({ id: "tl", name: "TL Person", username: "tl", is_admin: false })).at(-1)!;
  expect(named?.blocked).toBe("owner");
  await sql("update projects set owner_can_approve=true");
  const allowed = await decide(named!.id, { id: "tl", name: "TL Person", username: "tl", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  expect(allowed.complete).toBe(false);
});

test("strict matching assigns the flexible approver to the remaining group and policy delivery stays complete", async () => {
  await sql("update projects set owner_can_approve=true,one_many_roles=true");
  await sql("update members set roles=$1 where user_id='po'", [json(["PO", "Tech Lead"])]);
  await ingest("p", "m1", [snapshot()]);
  const gate = (await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0];
  await decide(gate.id, { id: "po", name: "PO Person", username: "po", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  expect(await jobsFor("m1")).toHaveLength(1);
  await sql("update projects set one_many_roles=false");
  const view = (await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0];
  expect(view.approvals.every((x) => x.by)).toBe(true);
  expect(JSON.stringify(view.delivery)).not.toContain("digest");
});

test("turning one_many_roles on delivers an already approved open gate once", async () => {
  await sql("update projects set owner_can_approve=true,one_many_roles=false");
  await sql("update members set roles=$1 where user_id='po'", [json(["PO", "Tech Lead"])]);
  await ingest("p", "m1", [snapshot()]);
  const gate = (await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0];
  await decide(gate.id, { id: "po", name: "PO Person", username: "po", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  expect(await jobsFor("m1")).toHaveLength(0);
  await session("admin");
  await patchProject(request("PATCH", "/api/projects/p", { policy: { ownerCanApprove: true, oneManyRoles: true } }), ctx("p"));
  expect(await jobsFor("m1")).toHaveLength(1);
});

test("member removal voids and stops queued work, preserves others, revokes sync, and kills unused pair codes", async () => {
  await sql("update machines set owner_id='po'");
  await sql("update projects set rules=$1", [json([{ stage: "intent-capture", requirements: [["PO"]] }])]);
  await sql("update projects set owner_can_approve=true");
  await ingest("p", "m1", [snapshot({ stage: "intent-capture" })]);
  await decide((await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0].id, { id: "po", name: "PO Person", username: "po", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  await ingest("p", "m1", [snapshot({ dir: "functional", stage: "functional-design" })]);
  const functional = (await gateItems({ id: "tl", name: "TL Person", username: "tl", is_admin: false })).find((x) => x.workId && x.stage === "functional-design")!;
  await decide(functional.id, { id: "tl", name: "TL Person", username: "tl", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  await sql("insert into pair_codes (code_hash,project_id,created_by,owner_id,expires_at) values ($1,'p','po','po',now()+interval '10 minutes')", [sha256("unused")]);
  await session("admin");
  expect((await result(await getUser(request("GET", "/api/users/po"), ctx("po")))).body.waiting).toBe(1);
  const removed = await result(await patchProject(request("PATCH", "/api/projects/p", { member: { userId: "po", isAdmin: false, roles: ["PO"], remove: true } }), ctx("p")));
  expect(removed.status).toBe(200);
  expect((await jobsFor("m1"))).toHaveLength(0);
  expect((await sql("select status,error from deliveries"))[0]).toMatchObject({ status: "stale", error: "คนที่กดถูกนำออกแล้ว" });
  expect((await sql("select voided_at from decisions where user_id='tl' and gate_id=$1", [functional.id]))[0].voided_at).toBeNull();
  expect((await sql("select count(*)::int as n from pair_codes"))[0].n).toBe(0);
  const syncResult = await result(await sync(request("POST", "/api/connector/sync", { aidlcVersion: "x", works: [], events: [] }, { authorization: "Bearer old-token" }), {}));
  expect(syncResult.status).toBe(401);
});

test("revoked delivery retries only after pairing and syncing the new machine", async () => {
  await sql("update projects set rules=$1", [json([{ stage: "intent-capture", requirements: [["PO"]] }])]);
  await ingest("p", "m1", [snapshot({ stage: "intent-capture" })]);
  await decide((await gateItems({ id: "po", name: "PO Person", username: "po", is_admin: false }))[0].id, { id: "po", name: "PO Person", username: "po", is_admin: false }, { kind: "approve", digest: "d1", note: null });
  const [delivery] = await sql<{ id: string }>("select id from deliveries");
  await sql("update deliveries set status='failed' where id=$1", [delivery.id]);
  await session("admin");
  await deleteMachine(request("DELETE", `/api/machines/m1`), ctx("m1"));
  const revokedAudits = (await sql<{ n: number }>("select count(*)::int as n from audit_log where action='machine_revoked'"))[0].n;
  await deleteMachine(request("DELETE", `/api/machines/m1`), ctx("m1"));
  expect((await sql<{ n: number }>("select count(*)::int as n from audit_log where action='machine_revoked'"))[0].n).toBe(revokedAudits);
  const oldRetry = await result(await retry(request("POST", `/api/deliveries/${delivery.id}/retry`), ctx(delivery.id)));
  expect(oldRetry.body.error).toBe("เครื่องเดิมถูกยกเลิกแล้ว จับคู่เครื่องใหม่ก่อน");
  const code = (await result(await createPairCode(request("POST", "/api/projects/p/pair", {}), ctx("p")))).body.code;
  const paired = (await result(await connectorPair(request("POST", "/api/connector/pair", { code, name: "New Machine" }), {}))).body;
  await ingest("p", (await sql<{ id: string }>("select id from machines where name='New Machine'"))[0].id, [snapshot({ stage: "intent-capture", at: "2026-12-29T02:00:00.000Z" })]);
  const retryResult = await result(await retry(request("POST", `/api/deliveries/${delivery.id}/retry`), ctx(delivery.id)));
  expect(retryResult.status).toBe(200);
  expect(await jobsFor((await sql<{ id: string }>("select id from machines where name='New Machine'"))[0].id)).toHaveLength(1);
  expect(paired.token).toBeTruthy();
});

test("disable ends sessions, blocks login, takes over sole project admin, and protects the last system admin", async () => {
  await sql("update members set is_admin=false where project_id='p' and user_id='admin'");
  await sql("insert into sessions (token_hash,user_id,expires_at) values ($1,'owner',now()+interval '1 day')", [sha256("owner-session")]);
  await session("admin");
  const disabled = await result(await patchUser(request("PATCH", "/api/users/owner", { disabled: true }), ctx("owner")));
  expect(disabled.body.tookOver).toEqual(["Project One"]);
  expect((await sql("select is_admin from members where project_id='p' and user_id='admin'"))[0].is_admin).toBe(true);
  const blocked = await result(await login(request("POST", "/api/auth/login", { username: "owner", password: "password-12345" }), {}));
  expect(blocked.status).toBe(403);
  const last = await result(await patchUser(request("PATCH", "/api/users/admin", { isAdmin: false }), ctx("admin")));
  expect(last.status).toBe(400);
});

test("own password change replaces the current session and ends only other sessions", async () => {
  await session("po");
  const oldToken = jar.get("awflow_session")!;
  await tx(async (q) => { await createSession(q, "po"); });
  const changed = await result(await password(request("POST", "/api/me/password", { current: "password-12345", next: "new-password-123" }), {}));
  expect(changed.body.ended).toBe(1);
  expect(jar.get("awflow_session")).not.toBe(oldToken);
  expect((await sql("select count(*)::int as n from sessions where user_id='po'"))[0].n).toBe(1);
});

test("audit has role/rule/account/login rows, no-op rule writes nothing, filters page, and is append-only", async () => {
  await session("admin");
  await login(request("POST", "/api/auth/login", { username: "nobody", password: "not-a-secret" }), {});
  await patchProject(request("PATCH", "/api/projects/p", { member: { userId: "other", isAdmin: false, roles: ["PO"] } }), ctx("p"));
  const rule = { stage: "intent-capture", requirements: [["BA"]] };
  await patchProject(request("PATCH", "/api/projects/p", { rule }), ctx("p"));
  await patchProject(request("PATCH", "/api/projects/p", { policy: { ownerCanApprove: true, oneManyRoles: true } }), ctx("p"));
  const before = (await sql<{ n: number }>("select count(*)::int as n from audit_log"))[0].n;
  await patchProject(request("PATCH", "/api/projects/p", { rule }), ctx("p"));
  expect((await sql<{ n: number }>("select count(*)::int as n from audit_log"))[0].n).toBe(before);
  await patchProject(request("PATCH", "/api/projects/p", { member: { userId: "other", isAdmin: false, roles: ["PO"], remove: true } }), ctx("p"));
  const missing = await result(await patchProject(request("PATCH", "/api/projects/p", { member: { userId: "other", isAdmin: false, roles: ["PO"], remove: true } }), ctx("p")));
  expect(missing.status).toBe(404);
  const page = await result(await auditPage(request("GET", "/api/audit?limit=2&topic=account"), {}));
  expect(page.status).toBe(200);
  expect(page.body.items.length).toBeLessThanOrEqual(2);
  await expect(sql("update audit_log set actor_name='x'")).rejects.toThrow();
  await expect(sql("delete from audit_log")).rejects.toThrow();
  expect(JSON.stringify(await sql("select detail from audit_log"))).not.toContain("not-a-secret");
});
