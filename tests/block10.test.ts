import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { hashPassword, sha256, startSession } from "@/server/auth";
import { json, sql } from "@/server/db";
import * as tokenRoute from "@/app/api/tokens/route";
import * as tokenIdRoute from "@/app/api/tokens/[id]/route";
import * as ruleSetRoute from "@/app/api/rule-sets/route";
import * as ruleSetExportRoute from "@/app/api/rule-sets/[id]/export/route";
import * as applyRoute from "@/app/api/projects/[id]/rules/apply/route";
import * as projectRoute from "@/app/api/projects/route";
import * as presetRoute from "@/app/api/rule-presets/route";
import * as projectsV1 from "@/app/api/v1/projects/route";
import * as auditV1 from "@/app/api/v1/audit/route";

const req = (method: string, pathname: string, body?: unknown, authorization?: string) => new Request(`http://localhost${pathname}`, {
  method,
  headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(authorization ? { authorization } : {}) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const rules = [{ stage: "functional-design", requirements: [["PO"]] }];

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, rule_sets cascade");
  await sql("update org_settings set rules='[]',roles='[\"PO\",\"BA\",\"UX\",\"Tech Lead\",\"QA\"]',role_renames='{}',audit_chain_start_id=null,audit_chain_head_id=null,audit_chain_head_hash=null");
  const password = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin,is_auditor) values ('admin','admin','Admin',$1,true,false),('auditor','auditor','Auditor',$1,false,true),('po','po','PO Person',$1,false,false)", [password]);
  await sql("insert into projects (id,name,rules) values ('p','Project One',$1)", [json(rules)]);
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','po',false,$1)", [json(["PO"])]);
});

test("API tokens are shown once, bearer-only, scoped, and revocable", async () => {
  await startSession("admin");
  const created = await tokenRoute.POST(req("POST", "/api/tokens", { name: "read only", projectIds: ["p"] }), {});
  expect(created.status).toBe(200);
  const createdBody = await created.json();
  expect(createdBody.token).toMatch(/^awf_/);
  const listed = await tokenRoute.GET(req("GET", "/api/tokens"), {});
  expect((await listed.json())[0].token).toBeUndefined();
  const token = createdBody.token as string;
  expect((await projectsV1.GET(req("GET", "/api/v1/projects", undefined, `Bearer ${token}`))).status).toBe(200);
  expect((await projectsV1.GET(req("GET", "/api/v1/projects"))).status).toBe(401);
  expect((await projectsV1.GET(req("GET", "/api/v1/projects", undefined, "Bearer connector-token"))).status).toBe(401);
  expect((await projectsV1.POST(req("POST", "/api/v1/projects", undefined, `Bearer ${token}`))).status).toBe(405);
  expect((await tokenIdRoute.DELETE(req("DELETE", "/api/tokens/missing"), ctx("missing"))).status).toBe(404);
  expect((await tokenIdRoute.DELETE(req("DELETE", `/api/tokens/${createdBody.id}`), ctx(createdBody.id))).status).toBe(200);
  expect((await projectsV1.GET(req("GET", "/api/v1/projects", undefined, `Bearer ${token}`))).status).toBe(401);
});

test("rate limiting is persisted and audit is available only to every-project tokens", async () => {
  await startSession("admin");
  const created = await tokenRoute.POST(req("POST", "/api/tokens", { name: "all" }), {});
  const token = (await created.json()).token as string;
  const [{ id }] = await sql<{ id: string }>("select id from api_tokens where name='all'");
  await sql("insert into api_token_rate_limits (token_id,window_start,request_count) values ($1,date_trunc('minute',now()),120)", [id]);
  const limited = await projectsV1.GET(req("GET", "/api/v1/projects", undefined, `Bearer ${token}`));
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBeTruthy();
  const audit = await auditV1.GET(req("GET", "/api/v1/audit", undefined, `Bearer ${token}`));
  expect(audit.status).toBe(429);
});

test("rule sets validate roles, apply through the shared project rule path, and export", async () => {
  await startSession("admin");
  const created = await ruleSetRoute.POST(req("POST", "/api/rule-sets", { name: "Strict", rules }), {});
  expect(created.status).toBe(200);
  const set = await created.json();
  const applied = await applyRoute.POST(req("POST", "/api/projects/p/rules/apply", { ruleSetId: set.id }), ctx("p"));
  expect(applied.status).toBe(200);
  expect((await sql<{ rules: unknown }>("select rules from projects where id='p'"))[0].rules).toEqual(rules);
  const exported = await ruleSetExportRoute.GET(req("GET", `/api/rule-sets/${set.id}/export`), ctx(set.id));
  expect(exported.status).toBe(200);
  expect(await exported.json()).toMatchObject({ format: "awflow-rules", version: 1, name: "Strict", rules });
  const bad = await ruleSetRoute.POST(req("POST", "/api/rule-sets", { name: "Bad", rules: [{ stage: "functional-design", requirements: [["Unknown"]] }] }), {});
  expect(bad.status).toBe(400);
  expect((await bad.json()).error).toContain("Unknown");
  const duplicate = await ruleSetRoute.POST(req("POST", "/api/rule-sets", { name: "strict", rules }), {});
  expect(duplicate.status).toBe(409);
});

test("built-in presets are listed, apply their policy, and respect organisation locks", async () => {
  await sql("insert into rule_sets (id,name,rules,built_in) values ('solo','__awflow_builtin_solo__',$1,'solo'),('small','__awflow_builtin_small__',$1,'small'),('full','__awflow_builtin_full__',$1,'full')", [json(rules)]);
  await startSession("admin");
  const listed = await ruleSetRoute.GET(req("GET", "/api/rule-sets"), {}), rows = await listed.json();
  expect(rows.filter((x: { builtIn?: boolean }) => x.builtIn).map((x: { id: string }) => x.id)).toEqual(["solo", "small", "full"]);
  expect(rows.find((x: { id: string }) => x.id === "small")).toMatchObject({ name: "Small team", recommended: true, description: "One other person approves; the work owner cannot", forbidden: false, policy: { ownerCanApprove: false, oneManyRoles: false } });
  const presets = await presetRoute.GET(req("GET", "/api/rule-presets"), {}), presetBody = await presets.json();
  expect(presetBody).toMatchObject({ soloForbidden: false, presets: [{ id: "solo" }, { id: "small", recommended: true }, { id: "full" }] });

  const created = await projectRoute.POST(req("POST", "/api/projects", { name: "Solo project", presetId: "solo" }), {}), createdBody = await created.json();
  expect(created.status).toBe(200);
  expect((await sql<{ owner_can_approve: boolean; one_many_roles: boolean }>("select owner_can_approve,one_many_roles from projects where id=$1", [createdBody.id]))[0]).toEqual({ owner_can_approve: true, one_many_roles: false });
  expect((await applyRoute.POST(req("POST", "/api/projects/p/rules/apply", { ruleSetId: "small" }), ctx("p"))).status).toBe(200);
  expect((await sql<{ owner_can_approve: boolean; one_many_roles: boolean }>("select owner_can_approve,one_many_roles from projects where id='p'"))[0]).toEqual({ owner_can_approve: false, one_many_roles: false });

  await sql("update org_settings set lock_owner=true,lock_roles=true");
  expect((await presetRoute.GET(req("GET", "/api/rule-presets"), {})).status).toBe(200);
  const locked = await (await presetRoute.GET(req("GET", "/api/rule-presets"), {})).json();
  expect(locked.soloForbidden).toBe(true);
  expect(locked.presets.slice(0, 2)).toMatchObject([{ id: "solo", forbidden: true }, { id: "small", forbidden: false }]);
  expect((await projectRoute.POST(req("POST", "/api/projects", { name: "Blocked solo", presetId: "solo" }), {})).status).toBe(403);
  expect((await projectRoute.POST(req("POST", "/api/projects", { name: "Still small", presetId: "small" }), {})).status).toBe(200);
  const { rulePreset } = await import("@/lib/rule-presets");
  // ทีมเล็กผ่านด้วยคนเดียวต่อขั้น เต็มรูปแบบยังต้องสองฝ่าย
  expect(rulePreset("small").rules.every((r) => r.requirements.length === 1)).toBe(true);
  expect(rulePreset("full").rules.some((r) => r.requirements.length === 2)).toBe(true);
});

test("every v1 list pages, filters by state, stays inside the token's projects and returns exactly the documented fields", async () => {
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('v1a','v1a','V One','x',true) on conflict do nothing");
  await sql("insert into projects (id,name,rules,demo) values ('va','A','[]',false),('vb','B','[]',false),('vd','D','[]',true)");
  for (const p of ["va", "vb", "vd"]) for (const n of [1, 2]) {
    await sql("insert into works (id,project_id,space,dir,data) values ($1,$2,'default',$3,$4)", [`${p}w${n}`, p, `d${n}`, JSON.stringify({ label: `Work ${n}`, lifecycle: "in-flight", completed: 1, planned: 2, currentStage: { slug: "code-generation" }, owner: null })]);
    await sql("insert into gates (id,work_id,stage,gate_key,round,version,docs,opened_at,digest,requirements,closed_at) values ($1,$2,'code-generation',$1,1,1,'[]',now(),'d','[[\"PO\"]]',$3)", [`${p}g${n}`, `${p}w${n}`, n === 2 ? new Date().toISOString() : null]);
    await sql("insert into questions (id,work_id,question_key,type,version,asked_at,digest,items,closed_at) values ($1,$2,$1,'chat',1,now(),'d','[{\"title\":\"SECRET QUESTION\"}]',$3)", [`${p}q${n}`, `${p}w${n}`, n === 2 ? new Date().toISOString() : null]);
  }
  const { audit } = await import("@/server/audit"), { tx } = await import("@/server/db");
  await tx(async (q) => audit(q, { action: "account_updated", topic: "account", actorName: "V", target: "V", detail: { before: { email: null }, after: { email: "person@example.test", name: "V" } } }));
  await sql("insert into api_tokens (id,name,token_hash,created_by,project_ids) values ('all','all',$1,'v1a',null),('one','one',$2,'v1a','[\"va\"]')", [sha256("awf_all"), sha256("awf_one")]);
  const routes = { projects: projectsV1, works: await import("@/app/api/v1/works/route"), approvals: await import("@/app/api/v1/approvals/route"), questions: await import("@/app/api/v1/questions/route"), audit: auditV1 };
  const { openapi } = await import("@/server/v1");
  expect(Object.keys(openapi.paths).sort()).toEqual(Object.keys(routes).map((r) => `/api/v1/${r}`).sort());
  type Page = { data: Record<string, unknown>[]; next: string | null };
  const get = async (name: keyof typeof routes, query: string, token = "awf_all") => { const r = await routes[name].GET(req("GET", `/api/v1/${name}${query}`, undefined, `Bearer ${token}`)); return { status: r.status, body: await r.json() as Page }; };
  for (const name of Object.keys(routes) as (keyof typeof routes)[]) {
    const whole = await get(name, ""), seen: unknown[] = [];
    expect(whole.status, name).toBe(200);
    let next: string | null = "";
    while (next !== null) { const page: Page = (await get(name, `?limit=1${next ? `&cursor=${next}` : ""}`)).body; expect(page.data.length).toBeLessThanOrEqual(1); seen.push(...page.data.map((x) => x.id)); next = page.next; }
    expect(seen, name).toEqual(whole.body.data.map((x) => x.id));
    expect(whole.body.data.length, name).toBeGreaterThan(0);
    const spec = (openapi.paths as unknown as Record<string, { get: { responses: Record<string, { content: { "application/json": { schema: { properties: { data: { items: { properties?: object } & object } } } } } }> } }>)[`/api/v1/${name}`].get.responses["200"].content["application/json"].schema.properties.data.items;
    for (const row of whole.body.data) expect(Object.keys(row).sort(), name).toEqual(Object.keys(spec.properties ?? spec).sort());
    expect(JSON.stringify(whole.body)).not.toMatch(/SECRET QUESTION|person@example/);
    if (name !== "audit") expect(JSON.stringify(whole.body)).not.toContain('"vd');
    if (name !== "projects" && name !== "audit") {
      expect((await get(name, "", "awf_one")).body.data.every((x) => x.project_id === "va"), name).toBe(true);
      expect((await get(name, "?project=vb", "awf_one")).status).toBe(404);
      expect((await get(name, "?project=vb&limit=1")).body.data[0].project_id).toBe("vb");
    }
  }
  for (const name of ["approvals", "questions"] as const) for (const state of ["open", "closed"]) {
    const rows = (await get(name, `?state=${state}&project=va`)).body.data;
    expect(rows).toHaveLength(1); expect(rows[0].state).toBe(state);
    expect((await get(name, `?state=${state}&limit=1`)).body.next).not.toBeNull();
  }
  expect((await get("approvals", "?state=odd")).status).toBe(400);
  expect((await get("audit", "?cursor=" + Buffer.from('{"id":"x"}').toString("base64url"))).status).toBe(400);
  expect((await get("audit", "", "awf_one")).status).toBe(404);
  await sql("update users set is_admin=false where id='v1a'");
  expect((await get("projects", "")).status).toBe(401);
});
