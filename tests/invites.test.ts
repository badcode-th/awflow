import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as acceptInvite } from "@/app/api/invites/accept/route";
import { POST as lookupInvite } from "@/app/api/invites/lookup/route";
import { DELETE as revokeInvite } from "@/app/api/projects/[id]/invites/[inviteId]/route";
import { GET as listInvites, POST as createInvite } from "@/app/api/projects/[id]/invites/route";
import { hashPassword, sha256, startSession } from "@/server/auth";
import { sql } from "@/server/db";

const request = (method: string, path: string, value?: unknown, headers: Record<string, string> = {}) => new Request(`http://localhost${path}`, {
  method, headers: value === undefined ? headers : { "content-type": "application/json", ...headers }, body: value === undefined ? undefined : JSON.stringify(value),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const inviteCtx = (id: string, inviteId: string) => ({ params: Promise.resolve({ id, inviteId }) });
const response = async (r: Response) => ({ status: r.status, body: await r.json() as Record<string, unknown> });
const tokenOf = (body: Record<string, unknown>) => new URL(body.link as string).hash.slice(1);

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, login_attempts, audit_log cascade");
  await sql("update org_settings set roles='[\"PO\",\"BA\"]',allowed_networks='[]',require_totp=false,audit_chain_start_id=null,audit_chain_start_hash=null,audit_chain_head_id=null,audit_chain_head_hash=null");
  const password = await hashPassword("admin-password");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('admin','admin','Admin',$1,true),('taken','taken','Taken',$1,false)", [password]);
  await sql("insert into projects (id,name) values ('p','Project One')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[\"PO\"]')");
});

async function makeInvite(name = "New Person", roles = ["PO"]) {
  await startSession("admin");
  const result = await response(await createInvite(request("POST", "/api/projects/p/invites", { name, roles }), ctx("p")));
  expect(result.status).toBe(200);
  return { result, token: tokenOf(result.body) };
}

test("creates a fragment link, looks up a live invite, and accepts with exact roles", async () => {
  const { result, token } = await makeInvite("New Person", ["BA"]);
  expect(result.body.link).toMatch(/^http:\/\/localhost\/invite#[A-Za-z0-9_-]{43}$/);
  const stored = await sql<{ token_hash: string; invited_name: string }>("select token_hash,invited_name from project_invites");
  expect(stored[0]).toMatchObject({ token_hash: sha256(token), invited_name: "New Person" });
  expect(JSON.stringify(stored)).not.toContain(token);

  jar.clear();
  const found = await response(await lookupInvite(request("POST", "/api/invites/lookup", { token }), {}));
  expect(found).toMatchObject({ status: 200, body: { project: { id: "p", name: "Project One" }, invitedName: "New Person", roles: ["BA"] } });
  expect(found.body.usernameSuggestion).toBe("new.person");

  const accepted = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "new-person", password: "password-12345" }), {}));
  expect(accepted).toMatchObject({ status: 200, body: { username: "new-person", roles: ["BA"], project: { name: "Project One" } } });
  expect(await sql("select 1 from members m join users u on u.id=m.user_id where m.project_id='p' and u.username='new-person' and not m.is_admin and m.roles='[\"BA\"]'::jsonb")).toHaveLength(1);
  expect((await sql("select action from audit_log where action like 'invite_%' order by id")).map((x: { action: string }) => x.action)).toEqual(["invite_created", "invite_accepted"]);
});

test("is single-use and returns one uniform invalid response after reuse or expiry", async () => {
  const { token } = await makeInvite();
  const first = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "first", password: "password-12345" }), {}));
  expect(first.status).toBe(200);
  const reused = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "second", password: "password-12345" }), {}));
  expect(reused).toMatchObject({ status: 400, body: { code: "invite_invalid", error: "คำเชิญนี้ไม่ถูกต้องหรือหมดอายุแล้ว" } });

  const expired = await makeInvite("Expired");
  await sql("update project_invites set expires_at=now()-interval '1 second' where token_hash=$1", [sha256(expired.token)]);
  const lookedUp = await response(await lookupInvite(request("POST", "/api/invites/lookup", { token: expired.token }), {}));
  expect(lookedUp).toMatchObject({ status: 400, body: { code: "invite_invalid", error: "คำเชิญนี้ไม่ถูกต้องหรือหมดอายุแล้ว" } });
});

test("lists without a token and revocation makes acceptance invalid", async () => {
  const { result, token } = await makeInvite("Revoked", ["PO", "BA"]);
  const inviteId = result.body.id as string;
  const listed = await response(await listInvites(request("GET", "/api/projects/p/invites"), ctx("p")));
  expect(listed).toMatchObject({ status: 200, body: { items: [{ id: inviteId, invitedName: "Revoked", roles: ["PO", "BA"] }] } });
  expect(JSON.stringify(listed.body)).not.toContain(token);
  const revoked = await response(await revokeInvite(request("DELETE", `/api/projects/p/invites/${inviteId}`), inviteCtx("p", inviteId)));
  expect(revoked.status).toBe(200);
  const accepted = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "revoked", password: "password-12345" }), {}));
  expect(accepted).toMatchObject({ status: 400, body: { code: "invite_invalid" } });
  expect((await sql("select action from audit_log where action like 'invite_%' order by id")).map((x: { action: string }) => x.action)).toEqual(["invite_created", "invite_revoked"]);
});

test("rechecks the inviter and allows only the system-admin/project-admin combination", async () => {
  const { token } = await makeInvite("Disabled inviter");
  await sql("update users set disabled_at=now() where id='admin'");
  const denied = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "disabled-inviter", password: "password-12345" }), {}));
  expect(denied).toMatchObject({ status: 400, body: { code: "invite_invalid" } });

  jar.clear();
  await startSession("taken");
  const forbidden = await response(await createInvite(request("POST", "/api/projects/p/invites", { name: "Nope", roles: ["PO"] }), ctx("p")));
  expect(forbidden.status).toBe(403);
});

test("serializes concurrent acceptance so exactly one request can consume a token", async () => {
  const { token } = await makeInvite("Race");
  jar.clear();
  const results = await Promise.all([
    acceptInvite(request("POST", "/api/invites/accept", { token, username: "race-a", password: "password-12345" }), {}),
    acceptInvite(request("POST", "/api/invites/accept", { token, username: "race-b", password: "password-12345" }), {}),
  ]);
  expect(results.map((r) => r.status).toSorted()).toEqual([200, 400]);
  expect((await sql("select count(*)::int as n from project_invites where used_at is not null"))[0].n).toBe(1);
  expect((await sql("select count(*)::int as n from members where project_id='p' and user_id in (select id from users where username in ('race-a','race-b'))"))[0].n).toBe(1);
});

test("throttles repeated acceptance attempts and applies the password policy", async () => {
  const { token } = await makeInvite("Throttle");
  const short = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "short", password: "short" }), {}));
  expect(short).toMatchObject({ status: 400, body: { error: "รหัสผ่านต้องยาวอย่างน้อย 10 ตัว" } });
  for (let i = 0; i < 5; i++) {
    const conflict = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "taken", password: "password-12345" }), {}));
    expect(conflict.status).toBe(409);
  }
  const throttled = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "taken", password: "password-12345" }), {}));
  expect(throttled).toMatchObject({ status: 429, body: { error: "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่" } });
});

test("public POST uses the shared origin check", async () => {
  const { token } = await makeInvite("Origin");
  jar.clear();
  const denied = await response(await acceptInvite(request("POST", "/api/invites/accept", { token, username: "origin", password: "password-12345" }, { origin: "https://evil.example" }), {}));
  expect(denied.status).toBe(403);
});
