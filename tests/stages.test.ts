import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import type { WorkSnapshot } from "../packages/connector/src/protocol";
import { snapshot } from "../packages/connector/src/snapshot";
import { allStages, groupStages, requirementsFor, STAGE_SLUGS, stageName } from "@/lib/stages";
import { hashPassword, sha256, startSession } from "@/server/auth";
import { ingest } from "@/server/core";
import { json, sql } from "@/server/db";
import { projectAdmin } from "@/server/views";
import { POST as sync } from "@/app/api/connector/sync/route";
import { GET as getStages } from "@/app/api/stages/route";
import { GET as getOrg, PATCH as patchOrg } from "@/app/api/org/route";
import { PATCH as patchProject } from "@/app/api/projects/[id]/route";
import { POST as createSet } from "@/app/api/rule-sets/route";
import { POST as importSet } from "@/app/api/rule-sets/import/route";

const req = (method: string, body?: unknown, token?: string) => new Request("http://localhost/api/x", { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const SIGN = { slug: "security-signoff", name: "Security Sign-off", phase: "construction" };
const admin = { id: "admin", name: "Admin", username: "admin", is_admin: true };
const setRule = (stage: string, role: string, project = "p") => patchProject(req("PATCH", { rule: { stage, requirements: [[role]] } }), ctx(project));
const send = (body: object) => sync(req("POST", { aidlcVersion: "2.12.0", works: null, events: [], ...body }, "tok"), {});
const listed = async () => ((await (await getStages(req("GET"), {})).json()) as { slug: string }[]).map((s) => s.slug);
const work = (): WorkSnapshot => ({
  space: "default", dir: "w", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 0, planned: 1, currentStage: { slug: SIGN.slug, name: SIGN.name }, lastActivity: "2026-12-29T01:00:00.000Z",
  hasSession: true, owner: null, openQuestions: [], issues: [], events: [], docs: [], questions: [], closed: [], units: [], trace: [],
  phases: [{ id: "construction", name: "Construction", stages: [{ slug: SIGN.slug, name: SIGN.name, number: "3.8", state: "awaiting-approval", inPlan: true, completedAt: null, revisions: 0 }] }],
  gates: [{ key: "1:a", stage: SIGN.slug, openedAt: "2026-12-29T01:00:00.000Z", round: 1, digest: "d", docs: [], kind: "stage", unit: null, context: null }],
});
const needs = async () => (await sql<{ requirements: string[][] }>("select requirements from gates"))[0].requirements;

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, rule_sets cascade");
  await sql("update org_settings set rules='[]',roles='[\"PO\",\"BA\",\"UX\",\"Tech Lead\",\"QA\"]',role_renames='{}'");
  const password = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('admin','admin','Admin',$1,true),('po','po','PO',$1,false),('out','out','Out',$1,false)", [password]);
  await sql("insert into projects (id,name) values ('p','One'),('p2','Two')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p2','admin',true,'[]'),('p','po',false,$1),('p2','out',false,'[]')", [json(["PO"])]);
  await sql("insert into machines (id,project_id,name,token_hash,owner_id) values ('m','p','Mac',$1,'admin')", [sha256("tok")]);
});

test("installed stages become rule targets before any work reaches them, and only in their own project", async () => {
  expect((await send({ stages: [SIGN, { slug: "code-generation", name: "x", phase: "construction" }, { slug: "boot", name: "Boot", phase: "initialization" }, { slug: "bad slug" }, null] })).status).toBe(200);
  expect(await sql("select slug,name,phase from project_stages")).toEqual([SIGN]);
  await startSession("admin");
  expect((await setRule(SIGN.slug, "QA")).status).toBe(200);
  expect((await setRule(SIGN.slug, "QA", "p2")).status).toBe(400);
  expect((await setRule("typo-stage", "QA")).status).toBe(400);
  const view = await projectAdmin(admin, "p");
  expect(view.stages).toEqual([SIGN]);
  expect(view.rules.find((r) => r.stage === SIGN.slug)?.requirements).toEqual([["QA"]]);
  await ingest("p", "m", [work()]);
  expect(await needs()).toEqual([["QA"]]);
});

test("an older connector still reveals a stage through its work, and an open gate follows the new rule", async () => {
  expect((await send({ works: [work()] })).status).toBe(200);
  expect(await needs()).toEqual([["Tech Lead"]]);
  await startSession("admin");
  expect((await setRule(SIGN.slug, "PO")).status).toBe(200);
  expect(await needs()).toEqual([["PO"]]);
});

test("a malformed stage list never blocks the sync", async () => {
  for (const stages of ["x", { a: 1 }, [1, "a", { slug: 5 }], [SIGN, { ...SIGN, name: "Again" }]]) expect((await send({ stages })).status).toBe(200);
  expect((await sql("select name from project_stages"))[0].name).toBe("Again");
});

test("organisation rules and rule sets accept known custom stages and reject unknown ones by name", async () => {
  await send({ stages: [SIGN] });
  await startSession("admin");
  const rule = { stage: SIGN.slug, requirements: [["QA"]] }, typo = { stage: "typo-stage", requirements: [["QA"]] };
  expect((await patchOrg(req("PATCH", { rules: [rule] }), {})).status).toBe(200);
  expect((await patchOrg(req("PATCH", { rules: [rule, typo] }), {})).status).toBe(400);
  await ingest("p", "m", [work()]);
  expect(await needs()).toEqual([["Tech Lead"], ["QA"]]);
  expect((await createSet(req("POST", { name: "A", rules: [rule] }), {})).status).toBe(200);
  const bad = await importSet(req("POST", { format: "awflow-rules", version: 1, name: "B", rules: [typo] }), {});
  expect(bad.status).toBe(400);
  expect((await bad.json()).error).toContain("typo-stage");
  // ขั้นที่ถอดออกแล้วต้องไม่ล็อกหน้ากฎกลาง
  await sql("delete from project_stages");
  const org = await (await getOrg(req("GET"), {})).json();
  expect((await patchOrg(req("PATCH", { ...org, lockOwner: true }), {})).status).toBe(200);
});

test("people see only the custom stages of their own projects", async () => {
  await send({ stages: [SIGN] });
  for (const [who, slugs] of [["po", [SIGN.slug]], ["out", []], ["admin", [SIGN.slug]]] as const) { jar.clear(); await startSession(who); expect(await listed()).toEqual(slugs); }
});

test("custom stages join their phase, keep built-in names, and unknown phases are shown apart", () => {
  const groups = groupStages([SIGN, { slug: "odd", name: "Odd", phase: null }, { slug: "code-generation", name: "Fake", phase: "ideation" }]);
  expect(groups.map(([, s]) => s.length).reduce((a, b) => a + b)).toBe(STAGE_SLUGS.length + 2);
  expect(groups.find(([name]) => name === "Construction")![1].at(-1)).toEqual({ slug: SIGN.slug, name: SIGN.name });
  expect(groups.at(-1)![1]).toEqual([{ slug: "odd", name: "Odd" }]);
  expect(allStages([]).length).toBe(STAGE_SLUGS.length);
  expect(stageName("security-signoff")).toBe("Security Signoff");
  expect(stageName("constructor")).toBe("Constructor");
  expect(requirementsFor("constructor", [])).toEqual([["Tech Lead"]]);
});

test("the connector reports installed stages and shows a per-Unit custom stage in Unit progress", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "awflow-stages-"));
  cpSync(path.join(import.meta.dirname, "../packages/reader/demo/workspace"), dir, { recursive: true });
  const graph = path.join(dir, ".claude/tools/data/stage-graph.json"), root = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync"), state = path.join(root, "aidlc-state.md");
  const stage = { ...SIGN, number: "3.8", for_each: "unit-of-work", plugin: "acme" };
  writeFileSync(graph, JSON.stringify([...JSON.parse(readFileSync(graph, "utf8")), stage, { ...stage, slug: "switched-off", enabled: false }]));
  writeFileSync(state, readFileSync(state, "utf8").replace(/^(- \[.\] code-generation .*)$/m, `$1\n- [ ] ${SIGN.slug} — EXECUTE`));
  mkdirSync(path.join(root, "inception/units-generation"), { recursive: true });
  writeFileSync(path.join(root, "inception/units-generation/unit-of-work-dependency.md"), "```yaml\nunits:\n  - name: u1\n    depends_on: []\n  - name: u2\n    depends_on: []\n```\n");
  mkdirSync(path.join(root, `construction/u1/${SIGN.slug}`), { recursive: true });
  writeFileSync(path.join(root, `construction/u1/${SIGN.slug}/report.md`), "report");
  const audit = path.join(root, "audit/demo-host-e2a42eddddfa.md");
  writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n## Unit\n**Timestamp**: 2099-01-01T00:00:01Z\n**Event**: GATE_APPROVED\n**Stage**: ${SIGN.slug}\n**Unit**: u2\n**Checkpoint**: Construction Unit Approval\n`);
  const scan = await snapshot(dir, { commits: false });
  expect(scan.stages).toContainEqual(SIGN);
  expect(scan.stages.some((s) => s.slug === "switched-off")).toBe(false);
  const units = scan.works.find((w) => w.dir === "261115-offline-sync")!.units;
  expect(units[0].stages.at(-1)).toEqual({ slug: SIGN.slug, state: "doing" });
  expect(units[1].stages.every((s) => s.state === "done")).toBe(true);
});
