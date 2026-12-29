import { beforeEach, expect, test, vi } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as addComment } from "@/app/api/gates/[id]/comments/route";
import { DELETE as deleteComment } from "@/app/api/comments/[id]/route";
import { POST as decideRoute } from "@/app/api/gates/[id]/decide/route";
import { POST as rolesRoute } from "@/app/api/org/roles/route";
import { hashPassword, startSession } from "@/server/auth";
import { decide, ingest } from "@/server/core";
import { json, sql } from "@/server/db";
import { gateDetail, gateItems, overview, projectAdmin } from "@/server/views";
import { blocks } from "@/lib/blocks";
import { resolveRole } from "@/lib/stages";

const request = (method: string, path: string, value?: unknown) => new Request(`http://localhost${path}`, {
  method, headers: value === undefined ? {} : { "content-type": "application/json" }, body: value === undefined ? undefined : JSON.stringify(value),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const result = async (response: Response) => ({ status: response.status, body: await response.json() });
const po = { id: "po", name: "PO Person", username: "po", is_admin: false as const };
const tl = { id: "tl", name: "TL Person", username: "tl", is_admin: false as const };

function snapshot(dir: string, stage = "functional-design", key = dir, openedAt = new Date().toISOString(), body = "one\n\ntwo"): WorkSnapshot {
  return {
    space: "default", dir, label: dir, description: null, scope: null, lifecycle: "in-flight", completed: 1, planned: 2,
    currentStage: { slug: stage, name: stage }, lastActivity: openedAt, hasSession: false, owner: null,
    openQuestions: [], issues: [], phases: [], events: [], units: [], trace: [], closed: [], questions: [],
    docs: [{ path: `${dir}.md`, name: `${dir}.md`, stage, sha: `sha-${dir}`, text: body }],
    gates: [{ kind: "stage", unit: null, context: null, key, stage, openedAt, round: 1, digest: `digest-${dir}`, docs: [{ path: `${dir}.md`, name: `${dir}.md`, sha: `sha-${dir}` }] }],
  };
}

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines cascade");
  await sql("update org_settings set roles=$1,role_renames='{}',rules='[]',lock_owner=false,lock_roles=false", [json(["PO", "BA", "UX", "Tech Lead", "QA"])]);
  const password = await hashPassword("password-12345");
  await sql(`insert into users (id,username,name,password_hash,is_admin) values
    ('admin','admin','Admin',$1,true),('po','po','PO Person',$1,false),('tl','tl','TL Person',$1,false),('other','other','Other Person',$1,false)`, [password]);
  await sql("insert into projects (id,name,rules) values ('p','Project One',$1)", [json([{ stage: "functional-design", requirements: [["PO"], ["Tech Lead"]] }])]);
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','po',false,$1),('p','tl',false,$2),('p','other',false,'[]')", [json(["PO"]), json(["Tech Lead"])]);
});

test("blocks keeps fenced code together and markdown re-exports the same splitter", async () => {
  expect(blocks("a\n\nb\n\n```\n\ninside\n```\n\nc")).toEqual(["a", "b", "```\n\ninside\n```", "c"]);
  const markdown = await import("@/components/markdown");
  expect(markdown.blocks).toBe(blocks);
});

test("comments reject stale documents, only authors delete, and change messages include selected comments", async () => {
  await ingest("p", null, [snapshot("comment")]);
  const gate = (await gateItems(po))[0];
  await startSession("po");
  const created = await result(await addComment(request("POST", `/api/gates/${gate.id}/comments`, { path: "comment.md", sha: "sha-comment", block: 1, body: "Please clarify this." }), ctx(gate.id)));
  expect(created.status).toBe(200);
  const id = created.body.id as string;
  const stale = await result(await addComment(request("POST", `/api/gates/${gate.id}/comments`, { path: "comment.md", sha: "old", block: 0, body: "stale" }), ctx(gate.id)));
  expect(stale.status).toBe(409);
  await startSession("other");
  expect((await result(await deleteComment(request("DELETE", `/api/comments/${id}`), ctx(id)))).status).toBe(403);
  await startSession("po");
  const changed = await result(await decideRoute(request("POST", `/api/gates/${gate.id}/decide`, { kind: "change", digest: "digest-comment", note: "", comments: [id] }), ctx(gate.id)));
  expect(changed.status).toBe(200);
  const [delivery] = await sql<{ message: string }>("select message from deliveries where gate_id=$1", [gate.id]);
  expect(delivery.message).toContain("Request Changes: Please address these comments.\n- comment.md, \"two\": Please clarify this. (PO Person)");
  expect((await sql<{ sent_at: Date | null }>("select sent_at from doc_comments where id=$1", [id]))[0].sent_at).not.toBeNull();
  const detail = await gateDetail(po, gate.id);
  expect(detail.docs[0].sha).toBe("sha-comment");
  expect(detail.comments[0]).toMatchObject({ id, quote: "two", sent: true, mine: true });
});

test("renaming a role keeps a half-approved open gate valid without rewriting its old decision", async () => {
  await ingest("p", null, [snapshot("rename")]);
  const gate = (await gateItems(po))[0];
  await decide(gate.id, po, { kind: "approve", digest: "digest-rename", note: null });
  await startSession("admin");
  expect((await result(await rolesRoute(request("POST", "/api/org/roles", { op: "rename", from: "PO", name: "Product Owner" }), {}))).status).toBe(200);
  expect((await sql<{ roles: string[] }>("select roles from members where user_id='po'"))[0].roles).toEqual(["Product Owner"]);
  expect((await sql<{ roles: string[] }>("select roles from decisions where gate_id=$1", [gate.id]))[0].roles).toEqual(["PO"]);
  await decide(gate.id, tl, { kind: "approve", digest: "digest-rename", note: null });
  expect((await gateDetail(tl, gate.id)).approvals.every((approval) => approval.by)).toBe(true);
});

test("waiting counts missing roles and uses the median of first valid decisions", async () => {
  await sql("update projects set rules=$1", [json([{ stage: "functional-design", requirements: [["PO"]] }])]);
  const now = Date.now();
  await ingest("p", null, [snapshot("wait-a", "functional-design", "a", new Date(now - 5 * 36e5).toISOString()), snapshot("wait-b", "functional-design", "b", new Date(now - 3 * 36e5).toISOString()), snapshot("wait-tl", "code-generation", "tl", new Date(now - 2 * 36e5).toISOString())]);
  const gates = await gateItems(po);
  expect(gates.map((gate) => [gate.work, gate.stage, gate.approvals])).toEqual(expect.arrayContaining([
    ["wait-a", "functional-design", expect.anything()], ["wait-b", "functional-design", expect.anything()],
  ]));
  await decide(gates.find((gate) => gate.work === "wait-a")!.id, po, { kind: "approve", digest: "digest-wait-a", note: null });
  await decide(gates.find((gate) => gate.work === "wait-b")!.id, po, { kind: "approve", digest: "digest-wait-b", note: null });
  const decisions = await sql<{ id: string; gate_id: string }>("select id,gate_id from decisions order by serial");
  await sql("update decisions set created_at=$2 where id=$1", [decisions[0].id, new Date(now - 2 * 36e5).toISOString()]);
  await sql("update decisions set created_at=$2 where id=$1", [decisions[1].id, new Date(now - 1 * 36e5).toISOString()]);
  const waiting = (await overview(po, null)).waiting;
  expect(waiting.find((row) => row.role === "PO")).toMatchObject({ open: 0, done: 2, medianHours: 2.5 });
  expect(waiting.find((row) => row.role === "Tech Lead")?.open).toBe(1);
});

const role = async (value: object) => result(await rolesRoute(request("POST", "/api/org/roles", value), {}));

test("a role's former name cannot be taken by another role, but it can be taken back", async () => {
  await startSession("admin");
  expect((await role({ op: "rename", from: "PO", name: "Product Owner" })).status).toBe(200);
  expect((await role({ op: "add", name: "po" })).status).toBe(409);
  expect((await role({ op: "rename", from: "QA", name: "PO" })).status).toBe(409);
  expect((await role({ op: "rename", from: "Product Owner", name: "PO" })).status).toBe(200);
  expect((await role({ op: "rename", from: "PO", name: "po" })).status).toBe(200);
  expect((await sql<{ roles: string[] }>("select roles from org_settings"))[0].roles[0]).toBe("po");
  const admin = await projectAdmin({ id: "admin", name: "Admin", username: "admin", is_admin: true }, "p");
  expect(admin.rules.find((x) => x.stage === "requirements-analysis")!.requirements).toEqual([["po", "BA"]]);
});

test("roles used by the default rules cannot be deleted, a free one can, and only admins may try", async () => {
  await startSession("admin");
  await sql("truncate projects cascade");
  expect((await role({ op: "remove", name: "Tech Lead" })).status).toBe(409);
  expect((await role({ op: "remove", name: "QA" })).status).toBe(200);
  await startSession("po");
  expect((await role({ op: "add", name: "Security" })).status).toBe(403);
  expect(resolveRole("constructor", {})).toBe("constructor");
});

test("comments cannot be sent twice, after deletion, or from another gate", async () => {
  await ingest("p", null, [snapshot("one"), snapshot("two")]);
  const gates = await gateItems(po), one = gates.find((g) => g.work === "one")!, two = gates.find((g) => g.work === "two")!;
  await startSession("po");
  const add = async (g: string, dir: string) => (await result(await addComment(request("POST", "/", { path: `${dir}.md`, sha: `sha-${dir}`, block: 0, body: "x" }), ctx(g)))).body.id as string;
  const a = await add(one.id, "one"), b = await add(two.id, "two"), gone = await add(one.id, "one");
  expect((await result(await deleteComment(request("DELETE", "/"), ctx(gone)))).status).toBe(200);
  const send = async (comments: string[]) => (await result(await decideRoute(request("POST", "/", { kind: "change", digest: "digest-one", note: "", comments }), ctx(one.id)))).status;
  expect(await send([])).toBe(400);
  expect(await send([b])).toBe(409);
  expect(await send([gone])).toBe(409);
  expect(await send([a])).toBe(200);
  expect(await send([a])).toBe(409);
  expect((await result(await deleteComment(request("DELETE", "/"), ctx(a)))).status).toBe(409);
  // รอ agent แก้อยู่ ไม่นับว่ารอคน
  expect((await overview(po, null)).waiting.find((x) => x.role === "Tech Lead")!.open).toBe(1);
});

test("an approval older than 30 days still counts on an open gate", async () => {
  await ingest("p", null, [snapshot("old", "functional-design", "old", new Date(Date.now() - 50 * 864e5).toISOString())]);
  const gate = (await gateItems(po))[0];
  await decide(gate.id, po, { kind: "approve", digest: "digest-old", note: null });
  await sql("update decisions set created_at=now()-interval '45 days'");
  const waiting = (await overview(po, null)).waiting;
  expect(waiting.find((x) => x.role === "PO")).toMatchObject({ open: 0, done: 0 });
  expect(waiting.find((x) => x.role === "Tech Lead")!.open).toBe(1);
});
