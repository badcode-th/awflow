import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { runPlan } from "../packages/connector/src/plan";
import { parsePlan, PLAN_FILE, renderPlan } from "../packages/connector/src/plan-file";
import { snapshot } from "../packages/connector/src/snapshot";
import { SHORT_PLAN, STAGE_SLUGS, starved } from "@/lib/stages";
import { hashPassword, sha256, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import { projectAdmin } from "@/server/views";
import { GET as connectorPlan } from "@/app/api/connector/plan/route";
import { POST as sync } from "@/app/api/connector/sync/route";
import { PUT } from "@/app/api/projects/[id]/plan/route";

const req = (method: string, body?: unknown, token?: string) => new Request("http://localhost/api/x", { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const put = (on: unknown) => PUT(req("PUT", { on }), { params: Promise.resolve({ id: "p" }) });
const send = (body: object) => sync(req("POST", { aidlcVersion: "2.12.0", works: null, events: [], ...body }, "tok"), {});
const view = async () => (await projectAdmin({ id: "admin", name: "Admin", username: "admin", is_admin: true }, "p")).plan;
const pairing = { url: "http://web", token: "tok", name: "Mac" };
const oldPath = process.env.PATH;

/** โปรเจกต์ตัวอย่างกับ bun ปลอมที่จดว่าถูกเรียก หรือล้มเมื่อมีไฟล์ fail */
function project() {
  const dir = mkdtempSync(path.join(tmpdir(), "awflow-plan-"));
  cpSync(path.join(import.meta.dirname, "../packages/reader/demo/workspace"), dir, { recursive: true });
  writeFileSync(path.join(dir, ".claude/tools/aidlc-graph.ts"), "");
  mkdirSync(path.join(dir, "bin"));
  writeFileSync(path.join(dir, "bin/bun"), `#!/bin/sh\necho "$@" >> calls\nif [ -f fail ]; then echo broken plan >&2; exit 1; fi\n`);
  chmodSync(path.join(dir, "bin/bun"), 0o755);
  process.env.PATH = `${path.join(dir, "bin")}:${oldPath}`;
  return dir;
}
const serve = (on: unknown) => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ on })));

beforeEach(async () => {
  jar.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  await sql("truncate users, projects cascade");
  await sql("insert into users (id,username,name,password_hash) values ('admin','admin','Admin',$1),('ba','ba','BA',$1)", [await hashPassword("password-12345")]);
  await sql("insert into projects (id,name) values ('p','One')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','ba',false,'[]')");
  await sql("insert into machines (id,project_id,name,token_hash,owner_id) values ('m','p','Mac',$1,'admin')", [sha256("tok")]);
});
afterEach(() => { process.env.PATH = oldPath; vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("a project admin turns stages off, the machine reads the choice, and the page shows when it is in use", async () => {
  await startSession("admin");
  expect(await view()).toMatchObject({ on: null, machines: [{ current: false }] });
  expect((await view()).stages.map((s) => s.slug)).toEqual(STAGE_SLUGS);
  expect((await put([...SHORT_PLAN].reverse())).status).toBe(200);
  expect(await (await connectorPlan(req("GET", undefined, "tok"), {})).json()).toEqual({ on: SHORT_PLAN });
  await send({ plan: ["state-init", ...SHORT_PLAN] });
  expect(await view()).toMatchObject({ by: "Admin", machines: [{ name: "Mac", current: true }] });
  await put(SHORT_PLAN.slice(1));
  expect((await view()).machines[0].current).toBe(false);
  await send({});
  expect((await view()).machines[0].current).toBe(false);
  expect(await sql("select action from audit_log where action='plan_saved' and project_id='p' order by id desc limit 2")).toHaveLength(2);
});

test("bad plans and people without rights are refused", async () => {
  expect((await put(SHORT_PLAN)).status).toBe(401);
  await startSession("ba");
  expect((await put(SHORT_PLAN)).status).toBe(403);
  jar.clear(); await startSession("admin");
  for (const bad of [[], "x", null, ["typo-stage"], ["state-init"], [...SHORT_PLAN, SHORT_PLAN[0]], [1]]) expect((await put(bad)).status).toBe(400);
  expect((await view()).on).toBeNull();
});

test("the installed list drives the page, and broken input never blocks the sync", async () => {
  const sign = { slug: "sign", name: "Sign", phase: "construction", needs: [["user-stories"], ["bad slug"], 5] };
  expect((await send({ stages: [{ slug: "user-stories", name: "x", phase: "inception" }, sign, null, { slug: "boot", name: "B", phase: "initialization" }], plan: { a: 1 } })).status).toBe(200);
  const { stages } = await view();
  expect(stages).toEqual([{ slug: "user-stories", name: "x", phase: "inception" }, { slug: "sign", name: "Sign", phase: "construction", needs: [["user-stories"]] }]);
  expect(starved(stages[1], new Set(["sign"]))).toEqual([["user-stories"]]);
  expect(starved(stages[1], new Set(["sign", "user-stories"]))).toEqual([]);
});

test("the plan command writes one file, keeps the team's own text, and the next snapshot reports it", async () => {
  const dir = project(), file = path.join(dir, PLAN_FILE);
  serve([...SHORT_PLAN, "not-installed"]);
  expect(await runPlan(dir, pairing)).toEqual({ on: SHORT_PLAN, missing: ["not-installed"] });
  expect(readFileSync(path.join(dir, "calls"), "utf8")).toBe(".claude/tools/aidlc-graph.ts compile\n");
  const scan = await snapshot(dir, { commits: false });
  expect(scan.plan!.filter((s) => STAGE_SLUGS.includes(s))).toEqual(SHORT_PLAN);
  expect(scan.stages.find((s) => s.slug === "user-stories")!.needs).toEqual([["requirements-analysis"]]);
  writeFileSync(file, readFileSync(file, "utf8").replace("depth: Standard", "depth: Minimal"));
  serve(["user-stories"]);
  await runPlan(dir, pairing);
  expect(readFileSync(file, "utf8")).toContain("depth: Minimal");
  expect(parsePlan(readFileSync(file, "utf8"))!.filter((s) => STAGE_SLUGS.includes(s))).toEqual(["user-stories"]);
});

test("a refused plan puts the previous file back, and a symlink is never followed", async () => {
  const dir = project(), file = path.join(dir, PLAN_FILE);
  writeFileSync(path.join(dir, "fail"), "");
  serve(SHORT_PLAN);
  await expect(runPlan(dir, pairing)).rejects.toThrow("broken plan");
  expect(existsSync(file)).toBe(false);
  mkdirSync(path.dirname(file), { recursive: true });
  const old = renderPlan([{ slug: "user-stories", name: "x", phase: "inception" }], [], null);
  writeFileSync(file, old);
  await expect(runPlan(dir, pairing)).rejects.toThrow("broken plan");
  expect(readFileSync(file, "utf8")).toBe(old);
  serve(null);
  await expect(runPlan(dir, pairing)).rejects.toThrow();
  const linked = project(), outside = mkdtempSync(path.join(tmpdir(), "awflow-out-"));
  symlinkSync(outside, path.join(linked, "aidlc/scopes"));
  serve(SHORT_PLAN);
  await expect(runPlan(linked, pairing)).rejects.toThrow("symlink");
});
