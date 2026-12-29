import { outdated } from "@/server/connector-build";
import { lstatSync, mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { hashPassword, sha256, startSession } from "@/server/auth";
import { json, sql } from "@/server/db";
import { status } from "@/server/views";
import * as templateRoute from "@/app/api/templates/route";
import * as templateNameRoute from "@/app/api/templates/[name]/route";
import * as connectorTemplateRoute from "@/app/api/connector/templates/route";
import * as syncRoute from "@/app/api/connector/sync/route";
import { runTemplates } from "../packages/connector/src/templates";

const req = (method: string, pathname: string, body?: unknown, authorization?: string) => new Request(`http://localhost${pathname}`, {
  method,
  headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(authorization ? { authorization } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const ctx = (name: string) => ({ params: Promise.resolve({ name }) });

beforeEach(async () => {
  jar.clear();
  await sql("truncate doc_templates, users, projects, machines cascade");
  await sql("update org_settings set audit_chain_start_id=null,audit_chain_head_id=null,audit_chain_head_hash=null");
  const password = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin,is_auditor) values ('admin','admin','Admin',$1,true,false),('auditor','auditor','Auditor',$1,false,true)", [password]);
  await sql("insert into projects (id,name,rules) values ('p','Project One',$1)", [json([])]);
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]')");
  await sql("insert into machines (id,project_id,name,token_hash,created_by,last_seen_at) values ('m','p','Machine',$1,'admin',null)", [sha256("machine-token")]);
});

test("shared templates validate, are admin-only to change, expose no body in audit detail, and are machine-readable", async () => {
  await startSession("admin");
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/bad_name", { body: "## x" }), ctx("bad_name"))).status).toBe(400);
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/a", { body: "no heading" }), ctx("a"))).status).toBe(400);
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/a-questions", { body: "## x" }), ctx("a-questions"))).status).toBe(400);
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/a", { body: "## Title\r\nbody" }), ctx("a"))).status).toBe(200);
  const listed = await templateRoute.GET(req("GET", "/api/templates"), {});
  expect(await listed.json()).toMatchObject([{ name: "a", body: "## Title\nbody", updatedBy: "Admin" }]);
  const machine = await connectorTemplateRoute.GET(req("GET", "/api/connector/templates", undefined, "Bearer machine-token"), {});
  expect(await machine.json()).toEqual({ templates: [{ name: "a", body: "## Title\nbody" }] });
  const logs = await sql<{ action: string; detail: Record<string, unknown> }>("select action,detail from audit_log where action in ('template_saved','template_deleted') order by id");
  expect(logs.at(-1)).toMatchObject({ action: "template_saved", detail: { size: 13 } });
  expect(JSON.stringify(logs)).not.toContain("## Title");

  await startSession("auditor");
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/a", { body: "## changed" }), ctx("a"))).status).toBe(403);
  expect((await templateNameRoute.DELETE(req("DELETE", "/api/templates/a"), ctx("a"))).status).toBe(403);
  expect((await templateRoute.GET(req("GET", "/api/templates"), {})).status).toBe(200);
  await startSession("admin");
  expect((await templateNameRoute.DELETE(req("DELETE", "/api/templates/a"), ctx("a"))).status).toBe(200);
  const deleted = await sql<{ action: string; detail: Record<string, unknown> }>("select action,detail from audit_log where action='template_deleted' order by id desc limit 1");
  expect(deleted[0]).toMatchObject({ action: "template_deleted", detail: { size: 13 } });
});

test("template limit and connector build sync are persisted, and only a different connector is reported old", async () => {
  await startSession("admin");
  for (let i = 0; i < 100; i++) await sql("insert into doc_templates (name,body,updated_by_name) values ($1,'## body','Admin')", [`t-${i}`]);
  expect((await templateNameRoute.PUT(req("PUT", "/api/templates/overflow", { body: "## body" }), ctx("overflow"))).status).toBe(409);
  const sync = await syncRoute.POST(req("POST", "/api/connector/sync", { aidlcVersion: null, build: "abcdef012345", works: null, events: [] }, "Bearer machine-token"), {});
  expect(sync.status).toBe(200);
  expect((await sql<{ connector_build: string }>("select connector_build from machines where id='m'"))[0].connector_build).toBe("abcdef012345");
  const [m] = (await status({ id: "admin", username: "admin", name: "Admin", is_admin: true })).machines, now = new Date();
  expect(m.outdated).toBe(outdated({ last_seen_at: now, connector_build: "abcdef012345" }));
  expect(outdated({ last_seen_at: now, connector_build: "abcdef012345" }, null)).toBe(false);
  expect(outdated({ last_seen_at: null, connector_build: null }, "abcdef012345")).toBe(false);
  expect(outdated({ last_seen_at: now, connector_build: null }, "abcdef012345")).toBe(true);
  expect(outdated({ last_seen_at: now, connector_build: "abcdef012345" }, "abcdef012345")).toBe(false);
});

test("connector templates refuse aidlc targets, validate server names, never follow output symlinks, and protect differing files", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "awflow-template-"));
  mkdirSync(path.join(root, "aidlc", "spaces", "default", "memory", "templates"), { recursive: true });
  const response = (templates: unknown) => Promise.resolve(new Response(JSON.stringify({ templates }), { status: 200, headers: { "content-type": "application/json" } }));
  let payload: unknown = [{ name: "guide", body: "## Guide\nnew" }];
  vi.stubGlobal("fetch", vi.fn(() => response(payload)))
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  try {
    await expect(runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, "aidlc/out", false)).rejects.toThrow();
    const out = await runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, undefined, false);
    expect(out.written).toEqual(["guide.md"]);
    expect(readFileSync(path.join(root, "awflow-templates/guide.md"), "utf8")).toBe("## Guide\nnew");
    writeFileSync(path.join(root, "awflow-templates/guide.md"), "## Old");
    expect((await runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, undefined, false)).skipped[0]).toContain("different file");
    await runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, undefined, true);
    expect(readFileSync(path.join(root, "awflow-templates/guide.md"), "utf8")).toBe("## Guide\nnew");
    payload = [{ name: "guide", body: "## Guide\nnew" }, { name: "link", body: "## Link" }];
    const link = path.join(root, "awflow-templates/link.md");
    symlinkSync(path.join(root, "outside.md"), link);
    const linkResult = await runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, undefined, true);
    expect(linkResult.skipped.join(" ")).toContain("link.md");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    vi.stubGlobal("fetch", vi.fn(() => response([{ name: "not_valid", body: "## bad" }])));
    await expect(runTemplates(root, { url: "http://localhost", token: "secret", name: "m" }, undefined, false)).rejects.toThrow();
  } finally { log.mockRestore(); vi.unstubAllGlobals(); }
});
