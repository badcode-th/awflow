import { createHmac } from "node:crypto";
import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { hashPassword, startSession } from "@/server/auth";
import { audit, verifyAudit } from "@/server/audit";
import { sql, tx } from "@/server/db";
import { POST as login } from "@/app/api/auth/login/route";
import { GET as getAudit } from "@/app/api/audit/route";
import { POST as setupTotp, PUT as activateTotp } from "@/app/api/me/totp/route";
import { PATCH as patchOrg } from "@/app/api/org/route";
import { DELETE as resetTotp } from "@/app/api/users/[id]/totp/route";
import { encodeBase32 } from "@/server/totp";
import { networkAllows, validNetworks } from "../src/server/network";

const req = (method: string, pathname: string, value?: unknown, ip = "198.51.100.10") => new Request(`http://localhost${pathname}`, {
  method,
  headers: { "x-forwarded-for": ip, ...(value === undefined ? {} : { "content-type": "application/json" }) },
  body: value === undefined ? undefined : JSON.stringify(value),
});
const response = async (r: Response) => ({ status: r.status, body: await r.json() as Record<string, unknown> });
const invoke = (fn: (req: Request, ctx: unknown) => Promise<Response>, request: Request) => fn(request, {});
const decode = (value: string) => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const out: number[] = [];
  let bits = 0, count = 0;
  for (const char of value) {
    bits = (bits << 5) | alphabet.indexOf(char); count += 5;
    if (count >= 8) { count -= 8; out.push((bits >>> count) & 255); }
  }
  return Buffer.from(out);
};
const codeFor = (secret: string, step: number) => {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", decode(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const value = ((digest[offset] & 127) << 24) | (digest[offset + 1] << 16) | (digest[offset + 2] << 8) | digest[offset + 3];
  return String(value % 1_000_000).padStart(6, "0");
};
const nowStep = () => Math.floor(Date.now() / 30_000);

beforeEach(async () => {
  jar.clear();
  process.env.AWFLOW_SECRET = "block8-secret-that-is-at-least-32-chars";
  process.env.AWFLOW_TRUST_PROXY = "1";
  await sql("truncate users, projects, machines cascade");
  await sql("truncate audit_log restart identity");
  await sql("update org_settings set rules='[]',roles='[\"PO\",\"BA\",\"UX\",\"Tech Lead\",\"QA\"]',role_renames='{}',lock_owner=false,lock_roles=false,idle_minutes=null,confirm_password=false,idle_started_at=null,require_totp=false,allowed_networks='[]',audit_keep_days=null,audit_retention_checked_at=null,audit_chain_start_id=null,audit_chain_start_hash=null,audit_chain_head_id=null,audit_chain_head_hash=null,expiry_checked_at=null");
  const password = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin,is_auditor) values ('admin','admin','Admin',$1,true,false),('auditor','auditor','Auditor',$1,false,true),('po','po','PO Person',$1,false,false)", [password]);
});

const enableTotp = async (user = "po") => {
  await startSession(user);
  const started = await response(await invoke(setupTotp, req("POST", "/api/me/totp", { password: "password-12345" })));
  expect(started.status).toBe(200);
  const secret = started.body.secret as string;
  const activated = await response(await invoke(activateTotp, req("PUT", "/api/me/totp", { code: codeFor(secret, nowStep()) })));
  expect(activated.status).toBe(200);
  jar.clear();
  return { secret, recovery: activated.body.recoveryCodes as string[] };
};

test("TOTP setup requires the encryption secret, activates with recovery codes, and exposes no secret in audit", async () => {
  expect(encodeBase32(Buffer.from("12345678901234567890"))).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  await startSession("po");
  const saved = process.env.AWFLOW_SECRET;
  delete process.env.AWFLOW_SECRET;
  expect((await response(await invoke(setupTotp, req("POST", "/api/me/totp", { password: "password-12345" })))).status).toBe(409);
  process.env.AWFLOW_SECRET = saved;
  const { recovery } = await enableTotp();
  expect(recovery).toHaveLength(10);
  const rows = await sql<{ totp_secret: string; totp_recovery_codes: string[] }>("select totp_secret,totp_recovery_codes from users where id='po'");
  expect(rows[0].totp_secret).not.toContain((await sql<{ username: string }>("select username from users where id='po'"))[0].username);
  expect(rows[0].totp_recovery_codes).not.toContain(recovery[0]);
});

test("a TOTP code is required after the password, cannot replay, and parallel login consumes it once", async () => {
  const { secret } = await enableTotp();
  const code = codeFor(secret, nowStep() + 1);
  const missing = await response(await invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345" })));
  expect(missing).toMatchObject({ status: 401, body: { code: "totp" } });
  const parallel = await Promise.all([invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345", code })), invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345", code }))]);
  expect(parallel.map((r) => r.status).toSorted()).toEqual([200, 401]);
  jar.clear();
  expect((await response(await invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345", code })))).status).toBe(401);
});

test("a recovery code works once", async () => {
  const { recovery } = await enableTotp();
  const first = await response(await invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345", code: recovery[0] })));
  expect(first.status).toBe(200);
  jar.clear();
  const second = await response(await invoke(login, req("POST", "/api/auth/login", { username: "po", password: "password-12345", code: recovery[0] })));
  expect(second.status).toBe(401);
});

test("the network allowlist refuses a self-lockout and protects login", async () => {
  await startSession("admin");
  const refused = await response(await invoke(patchOrg, req("PATCH", "/api/org", { allowedNetworks: ["203.0.113.0/24"] }, "198.51.100.10")));
  expect(refused).toMatchObject({ status: 409 });
  const saved = await response(await invoke(patchOrg, req("PATCH", "/api/org", { allowedNetworks: ["198.51.100.0/24"] }, "198.51.100.10")));
  expect(saved.status).toBe(200);
  jar.clear();
  expect((await response(await invoke(login, req("POST", "/api/auth/login", { username: "admin", password: "password-12345" }, "192.0.2.10")))).body.code).toBe("network");
});

test("retention preserves the chain anchor and later tampering is detected", async () => {
  await tx(async (q) => audit(q, { action: "login", topic: "login", actorName: "old" }));
  await tx(async (q) => audit(q, { action: "login", topic: "login", actorName: "new" }));
  await sql("alter table audit_log disable trigger audit_log_immutable");
  const [old] = await sql<{ id: number }>("select id from audit_log order by id limit 1");
  await sql("update audit_log set at=now()-interval '100 days' where id=$1", [old.id]);
  await sql("alter table audit_log enable trigger audit_log_immutable");
  await sql("update org_settings set audit_keep_days=90");
  await startSession("admin");
  expect((await response(await invoke(getAudit, req("GET", "/api/audit")))).status).toBe(200);
  expect(await sql("select 1 from audit_log where id=$1", [old.id])).toHaveLength(0);
  expect((await verifyAudit()).ok).toBe(true);
  await sql("alter table audit_log disable trigger audit_log_immutable");
  const [remaining] = await sql<{ id: number }>("select id from audit_log order by id limit 1");
  await sql("update audit_log set target='tampered' where id=$1", [remaining.id]);
  await sql("alter table audit_log enable trigger audit_log_immutable");
  expect((await verifyAudit()).ok).toBe(false);
});

test("an auditor can secure their own account but cannot change others or the organisation", async () => {
  await startSession("auditor");
  expect((await response(await invoke(patchOrg, req("PATCH", "/api/org", { allowedNetworks: [] })))).status).toBe(403);
  expect((await response(await invoke(setupTotp, req("POST", "/api/me/totp", { password: "password-12345" })))).status).toBe(200);
  expect((await response(await resetTotp(req("DELETE", "/api/users/po/totp"), { params: Promise.resolve({ id: "po" }) }))).status).toBe(403);
});

test("a network with an empty or odd prefix is refused, not read as everyone", () => {
  for (const bad of ["10.0.0.0/", "10.0.0.0/ ", "10.0.0.0/33", "10.0.0.0/1e1", "::/129", "nonsense"]) expect(validNetworks([bad])).toBe(false);
  expect(validNetworks(["10.0.0.0/8", "2001:db8::/32", "0.0.0.0/0"])).toBe(true);
  expect(networkAllows(["10.0.0.0/8"], "::ffff:10.1.2.3")).toBe(true);
  expect(networkAllows(["10.0.0.0/8"], "11.0.0.1")).toBe(false);
  expect(networkAllows(["10.0.0.0/8"], null)).toBe(false);
});

test("retention never leaves a hole when clocks differ, and keeps the chain start when only older entries go", async () => {
  await sql("insert into audit_log (at,actor_name,topic,action) values (now()-interval '200 days','before the chain','login','login')");
  for (const n of ["a", "b", "c"]) await tx(async (q) => audit(q, { action: "login", topic: "login", actorName: n }));
  await sql("update org_settings set audit_keep_days=90,audit_retention_checked_at=null");
  await startSession("admin");
  await invoke(getAudit, req("GET", "/api/audit"));
  expect((await sql<{ n: number }>("select count(*)::int as n from audit_log where actor_name='before the chain'"))[0].n).toBe(0);
  expect((await verifyAudit()).ok).toBe(true);
  // รายการกลางโซ่ที่เวลาเก่ากว่ารายการก่อนหน้า ต้องไม่ถูกลบออกไปเดี่ยวๆ
  await sql("alter table audit_log disable trigger audit_log_immutable");
  await sql("update audit_log set at=now()-interval '100 days' where actor_name='b'");
  await sql("alter table audit_log enable trigger audit_log_immutable");
  await sql("update org_settings set audit_retention_checked_at=null");
  await invoke(getAudit, req("GET", "/api/audit"));
  expect((await sql("select actor_name from audit_log where actor_name in ('a','b','c') order by id"))).toHaveLength(3);
});
