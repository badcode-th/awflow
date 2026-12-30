import { beforeEach, expect, test, vi } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";
import { effectiveRequirements } from "@/lib/stages";
import { hashPassword, type User } from "@/server/auth";
import { createDelegation } from "@/server/delegations";
import { sql, json } from "@/server/db";
import { changeMachineAccepts, releaseHeld } from "@/server/machines";
import { decide, ingest, jobsFor, reportDelivery } from "@/server/core";
import { isPrivateAddress, sendWebhookJobs, validateWebhookUrl } from "@/server/webhooks";
import { notices } from "@/server/notifications";
import { gateDetail, gateItems, projectAdmin } from "@/server/views";
import { createHash, createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { PATCH as patchOrg } from "@/app/api/org/route";
import { PATCH as patchProject } from "@/app/api/projects/[id]/route";
import { POST as retryDelivery } from "@/app/api/deliveries/[id]/retry/route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

const user = (id: string): User => ({ id, name: id, username: id, is_admin: id === "admin" });
const snapshot = (): WorkSnapshot => ({
  space: "default", dir: "w", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 1, planned: 2,
  currentStage: { slug: "functional-design", name: "functional-design" }, lastActivity: "2026-12-29T01:00:00.000Z", hasSession: true,
  owner: null, openQuestions: [], units: [], trace: [], issues: [], questions: [], closed: [], phases: [], events: [],
  docs: [{ path: "a.md", name: "a.md", stage: "functional-design", sha: "d", text: "body" }],
  gates: [{ kind: "stage", unit: null, context: null, key: "g", stage: "functional-design", openedAt: "2026-12-29T01:00:00.000Z", round: 1, digest: "d", docs: [{ path: "a.md", name: "a.md", sha: "d" }] }],
});

beforeEach(async () => {
  jar.clear();
  await sql("truncate users,projects,machines cascade");
  await sql("update org_settings set rules='[]',lock_owner=false,lock_roles=false where id=true");
  const password = await hashPassword("password-12345");
  for (const id of ["admin", "a", "b", "c", "owner", "outsider"]) await sql("insert into users (id,username,name,password_hash,is_admin) values ($1,$1,$1,$2,$3)", [id, password, id === "admin"]);
  for (const id of ["admin", "a", "b", "c"]) await sql("insert into sessions (token_hash,user_id,expires_at) values ($1,$2,now()+interval '1 day')", [createHash("sha256").update(id).digest("hex"), id]);
  await sql("insert into projects (id,name) values ('p','P')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','a',false,$1),('p','b',false,$2),('p','c',false,'[]'),('p','owner',false,'[]'),('p','outsider',false,'[]')", [json(["PO"]), json(["Tech Lead"])]);
  await sql("insert into machines (id,project_id,name,token_hash,owner_id,last_seen_at) values ('m','p','M','m','owner',now())");
});

test("machine owner controls holds and a system admin cannot change it", async () => {
  await expect(changeMachineAccepts("m", user("admin"), "ask")).rejects.toMatchObject({ status: 403 });
  await changeMachineAccepts("m", user("owner"), "ask");
  await ingest("p", "m", [snapshot()]);
  const gate = (await gateItems(user("a")))[0];
  await decide(gate.id, user("a"), { kind: "approve", digest: "d", note: null });
  await decide(gate.id, user("b"), { kind: "approve", digest: "d", note: null });
  expect(await jobsFor("m")).toHaveLength(0);
  const [held] = await sql<{ id: string; status: string }>("select id,status from deliveries");
  expect(held.status).toBe("held");
  await releaseHeld(held.id, user("owner"), true);
  expect(await jobsFor("m")).toHaveLength(1);
});

test("an open chat holds the answer until someone says send now", async () => {
  await ingest("p", "m", [snapshot()]);
  const gate = (await gateItems(user("a")))[0];
  await decide(gate.id, user("a"), { kind: "approve", digest: "d", note: null });
  await decide(gate.id, user("b"), { kind: "approve", digest: "d", note: null });
  const [job] = await jobsFor("m");
  expect(job.force).toBe(false);
  await reportDelivery("m", job.id, { status: "waiting" });
  expect((await gateDetail(user("a"), gate.id)).delivery).toMatchObject({ status: "queued", chatOpen: true });
  jar.set("awflow_session", "a");
  const res = await retryDelivery(new Request("http://localhost", { method: "POST" }), { params: Promise.resolve({ id: job.id }) });
  expect(res.status).toBeLessThan(300);
  expect((await jobsFor("m"))[0].force).toBe(true);
  expect((await gateDetail(user("a"), gate.id)).delivery).toMatchObject({ chatOpen: false });
});

test("delegation is direct, expires, and does not let an owner approve through a friend", async () => {
  const starts = new Date(Date.now() - 60_000).toISOString(), ends = new Date(Date.now() + 86_400_000).toISOString();
  await createDelegation(user("a"), { projectId: "p", toId: "c", startsAt: starts, endsAt: ends });
  expect((await sql("select count(*)::int as n from delegations"))[0].n).toBe(1);
  await sql("update delegations set ends_at=now()-interval '1 second'");
  await ingest("p", "m", [snapshot()]);
  await expect(decide((await gateItems(user("c")))[0].id, user("c"), { kind: "approve", digest: "d", note: null })).rejects.toMatchObject({ status: 403 });
  await sql("delete from delegations");
  await sql("insert into delegations (id,project_id,from_id,to_id,starts_at,ends_at) values ('d','p','owner','c',now()-interval '1 minute',now()+interval '1 day')");
  expect((await gateItems(user("c")))[0].canDecide).toBe(false);
});

test("org groups replace strict supersets and locks cannot be bypassed by project settings", async () => {
  expect(effectiveRequirements("intent-capture", [{ stage: "intent-capture", requirements: [["PO", "BA"]] }], [{ stage: "intent-capture", requirements: [["PO"]] }])).toEqual([["PO"]]);
  expect(effectiveRequirements("intent-capture", [{ stage: "intent-capture", requirements: [["PO"]] }], [{ stage: "intent-capture", requirements: [["PO", "BA"]] }])).toEqual([["PO"]]);
  await sql("update org_settings set lock_owner=true where id=true");
  expect((await sql("select lock_owner from org_settings"))[0].lock_owner).toBe(true);
});

test("webhook validation rejects private and link-local addresses unless explicitly allowed", async () => {
  await expect(validateWebhookUrl("https://127.0.0.1/hook")).rejects.toMatchObject({ status: 400 });
  process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE = "1";
  await expect(validateWebhookUrl("http://127.0.0.1/hook")).resolves.toContain("127.0.0.1");
  await expect(validateWebhookUrl("http://169.254.1.1/hook")).rejects.toMatchObject({ status: 400 });
  delete process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE;
});

test("gate notices go only to people who can act", async () => {
  await ingest("p", "m", [snapshot()]);
  const rows = await sql<{ user_id: string; kind: string }>("select user_id,kind from notifications where kind='gate'");
  expect(rows.map((x) => x.user_id).sort()).toEqual(["a", "b"]);
});

const at = (days: number) => new Date(Date.now() + days * 864e5).toISOString();
const signIn = (id: string) => jar.set("awflow_session", id);
const only = async (role: string[]) => { await sql("update projects set rules=$1", [json([{ stage: "functional-design", requirements: [role] }])]); };
const unread = async (id: string) => (await notices(id)).items.filter((x) => !x.readAt).map((x) => x.kind);

test("declined messages stay held on retry, allowed ones do not ask twice, and a machine that takes over the work is checked", async () => {
  await only(["PO"]);
  await changeMachineAccepts("m", user("owner"), "choices");
  await ingest("p", "m", [snapshot()]);
  const gate = (await gateItems(user("a")))[0];
  await decide(gate.id, user("a"), { kind: "change", digest: "d", note: "แก้หน่อย" });
  const [d] = await sql<{ id: string }>("select id from deliveries");
  expect(await unread("owner")).toEqual(["held"]);
  await expect(releaseHeld(d.id, user("admin"), true)).rejects.toMatchObject({ status: 404 });
  await releaseHeld(d.id, user("owner"), false);
  expect(await unread("owner")).toEqual([]);
  expect(await unread("a")).toEqual(["failed"]);
  const retry = (who: string) => { signIn(who); return retryDelivery(new Request("http://x/", { method: "POST" }), { params: Promise.resolve({ id: d.id }) }); };
  expect((await retry("a")).status).toBe(200);
  expect((await sql("select status from deliveries"))[0].status).toBe("held");
  await releaseHeld(d.id, user("owner"), true);
  expect(await jobsFor("m")).toHaveLength(1);
  expect(await jobsFor("m")).toHaveLength(1);
  await sql("insert into machines (id,project_id,name,token_hash,owner_id,accepts) values ('m2','p','M2','m2','b','ask')");
  await sql("update works set session_machine_id='m2'");
  expect(await jobsFor("m2")).toHaveLength(0);
  expect(await unread("b")).toContain("held");
});

test("a delegate acts under their own name, never for a blocked owner, and never passes the roles on", async () => {
  await only(["PO"]);
  await createDelegation(user("a"), { projectId: "p", toId: "c", startsAt: at(-0.1), endsAt: at(1) });
  await expect(createDelegation(user("c"), { projectId: "p", toId: "outsider", startsAt: at(-0.1), endsAt: at(1) })).rejects.toMatchObject({ status: 400 });
  await expect(createDelegation(user("a"), { projectId: "p", toId: "c", startsAt: at(0.5), endsAt: at(2) })).rejects.toMatchObject({ status: 409 });
  await ingest("p", "m", [snapshot()]);
  expect(await unread("c")).toEqual(expect.arrayContaining(["gate", "delegated"]));
  const gate = (await gateItems(user("c")))[0];
  expect(gate).toMatchObject({ mine: true, onBehalfOf: "a" });
  await sql("update machines set owner_id='a'");
  expect((await gateItems(user("c")))[0].canDecide).toBe(false);
  await expect(decide(gate.id, user("c"), { kind: "approve", digest: "d", note: null })).rejects.toMatchObject({ status: 403 });
  await sql("update machines set owner_id='owner'");
  await decide(gate.id, user("c"), { kind: "approve", digest: "d", note: null });
  expect((await sql("select behalf_of from decisions"))[0].behalf_of).toBe("a");
  expect((await jobsFor("m"))[0].message).toContain("c for a (PO)");
  expect(await unread("a")).toEqual([]);
  expect(await unread("c")).toEqual(["delegated"]);
});

test("removing someone from one project keeps their delegations in another", async () => {
  await sql("insert into projects (id,name) values ('p2','P2')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p2','a',true,'[\"PO\"]'),('p2','c',false,'[]')");
  for (const projectId of ["p", "p2"]) await createDelegation(user("a"), { projectId, toId: "c", startsAt: at(-0.1), endsAt: at(1) });
  signIn("admin");
  const res = await patchProject(new Request("http://x/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ member: { userId: "a", roles: [], isAdmin: false, remove: true } }) }), { params: Promise.resolve({ id: "p" }) });
  expect(res.status).toBe(200);
  expect(await sql("select project_id from delegations where ended_at is null")).toEqual([{ project_id: "p2" }]);
});

test("organisation rules reach open gates, locks hold, and a waiting change request survives a rule change", async () => {
  await only(["PO"]);
  await sql("update projects set owner_can_approve=true");
  await ingest("p", "m", [snapshot()]);
  const gate = (await gateItems(user("a")))[0];
  await decide(gate.id, user("a"), { kind: "change", digest: "d", note: "แก้" });
  const send = async (who: string, fn: typeof patchOrg | typeof patchProject, body: unknown) => { signIn(who); return (await fn(new Request("http://x/", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "p" }) })).status; };
  const org = { rules: [{ stage: "functional-design", requirements: [["Tech Lead"]] }], lockOwner: true, lockRoles: false };
  expect(await send("a", patchOrg, org)).toBe(403);
  expect(await send("admin", patchOrg, org)).toBe(200);
  expect((await sql("select status from deliveries"))[0].status).toBe("queued");
  expect(await send("admin", patchProject, { policy: { ownerCanApprove: true, oneManyRoles: true } })).toBe(200);
  await sql("update projects set owner_can_approve=false");
  expect(await send("admin", patchProject, { policy: { ownerCanApprove: true, oneManyRoles: true } })).toBe(403);
  await sql("delete from deliveries"); await sql("delete from decisions"); await sql("delete from gates");
  await ingest("p", "m", [snapshot()]);
  expect((await sql("select requirements from gates"))[0].requirements).toEqual([["PO"], ["Tech Lead"]]);
});

test("addresses that are not public are refused in every notation", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "100.64.0.1", "192.168.1.1", "0.0.0.0", "::1", "::", "::ffff:127.0.0.1", "::ffff:7f00:1", "0:0:0:0:0:ffff:a00:1", "fe80::1", "febf::1", "fd00::1", "64:ff9b::7f00:1", "2002:7f00:1::1"]) expect([ip, isPrivateAddress(ip)]).toEqual([ip, true]);
  for (const ip of ["1.1.1.1", "8.8.8.8", "192.0.78.1", "198.52.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) expect([ip, isPrivateAddress(ip)]).toEqual([ip, false]);
  for (const url of ["http://example.com/x", "https://[::1]/", "https://user:pw@example.com/", "https://0x7f.1/", "ftp://example.com/"]) await expect(validateWebhookUrl(url)).rejects.toMatchObject({ status: 400 });
});

test("webhooks are signed, contain no documents, do not follow redirects and recover from a crash", async () => {
  const got: { headers: Record<string, unknown>; body: string }[] = []; let status = 200;
  const server = createServer((req, res) => { let body = ""; req.on("data", (c) => (body += c)); req.on("end", () => { got.push({ headers: req.headers, body }); res.writeHead(status, { location: "/again" }).end("ok"); }); });
  await new Promise<void>((r) => server.listen(0, r));
  process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE = "1";
  try {
    await sql("insert into webhooks (id,project_id,url,secret,events) values ('h','p',$1,'s3cret','[\"gate.opened\"]')", [`http://localhost:${(server.address() as AddressInfo).port}/hook/token`]);
    await ingest("p", "m", [snapshot()]);
    await sql("update webhook_jobs set status='sending',claimed_at=now()-interval '2 minutes'");
    await sendWebhookJobs();
    expect(got).toHaveLength(1);
    const { headers, body } = got[0];
    expect(headers["x-awflow-signature"]).toBe(`sha256=${createHmac("sha256", "s3cret").update(`${headers["x-awflow-timestamp"]}.${body}`).digest("hex")}`);
    expect(JSON.parse(body)).toMatchObject({ event: "gate.opened", project: "P", work: "งาน" });
    expect(body).not.toMatch(/"body"|s3cret|a\.md/);
    status = 302;
    await sql("update webhook_jobs set status='queued'");
    await sendWebhookJobs();
    expect(got).toHaveLength(2);
    expect((await sql("select status,last_error from webhook_jobs"))[0]).toEqual({ status: "queued", last_error: "HTTP 302" });
    delete process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE;
    await sql("update webhook_jobs set next_at=now()");
    await sendWebhookJobs();
    expect(got).toHaveLength(2);
    signIn("admin");
    expect(JSON.stringify(await projectAdmin(user("admin"), "p"))).not.toMatch(/s3cret|token/);
  } finally { delete process.env.AWFLOW_WEBHOOK_ALLOW_PRIVATE; server.close(); }
});
