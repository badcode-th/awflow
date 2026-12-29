import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as login } from "@/app/api/auth/login/route";
import { POST as password } from "@/app/api/me/password/route";
import { PATCH as patchUser } from "@/app/api/users/[id]/route";
import { hashPassword, sha256, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import * as auth from "@/server/auth";

const req = (body: unknown, headers: Record<string, string> = {}) => new Request("http://localhost/api/auth/login", {
  method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body),
});
const read = async (r: Response) => ({ status: r.status, body: await r.json() });
const loginAs = (username: string, pass = "password-12345", headers: Record<string, string> = {}) => login(req({ username, password: pass }, headers), {});
const passwordReq = (current: string) => new Request("http://localhost/api/me/password", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current, next: "new-password-123" }),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, known_devices, login_attempts, audit_log cascade");
  const hash = await hashPassword("password-12345");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('admin','admin','Admin',$1,true),('owner','owner','Owner',$1,false),('other','other','Other',$1,false)", [hash]);
});

test("unknown failures use a separate bucket from the owner's known device", async () => {
  expect((await read(await loginAs("owner"))).status).toBe(200);
  const device = jar.get("awflow_device")!;
  jar.clear();
  for (let i = 0; i < 5; i++) expect((await read(await loginAs("owner", "wrong"))).status).toBe(401);
  expect((await read(await loginAs("owner", "wrong"))).status).toBe(429);
  jar.set("awflow_device", device);
  expect((await read(await loginAs("owner"))).status).toBe(200);
  expect(device).toBe(jar.get("awflow_device"));
  expect((await sql<{ bucket: string }>("select bucket from login_attempts where bucket=$1", [sha256("owner")])).length).toBe(1);
});

test("each known device has its own limit and another user's token is ignored", async () => {
  expect((await read(await loginAs("owner"))).status).toBe(200);
  const first = jar.get("awflow_device")!;
  jar.clear();
  expect((await read(await loginAs("owner"))).status).toBe(200);
  const second = jar.get("awflow_device")!;
  expect(second).not.toBe(first);

  jar.set("awflow_device", first);
  jar.delete("awflow_session");
  for (let i = 0; i < 5; i++) expect((await read(await loginAs("owner", "wrong"))).status).toBe(401);
  expect((await read(await loginAs("owner", "wrong"))).status).toBe(429);
  jar.set("awflow_device", second);
  for (let i = 0; i < 5; i++) expect((await read(await loginAs("owner", "wrong"))).status).toBe(401);
  expect((await read(await loginAs("owner", "wrong"))).status).toBe(429);

  jar.set("awflow_device", first);
  await sql("delete from login_attempts");
  for (let i = 0; i < 5; i++) expect((await read(await loginAs("other", "wrong"))).status).toBe(401);
  expect((await read(await loginAs("other", "wrong"))).status).toBe(429);
  expect((await sql<{ bucket: string }>("select bucket from login_attempts where bucket=$1", [sha256("other")])).length).toBe(1);
});

test("parallel failures reserve at most five password checks and correct password stays locked", async () => {
  const check = vi.spyOn(auth, "checkPassword").mockResolvedValue(false);
  const results = await Promise.all(Array.from({ length: 20 }, () => loginAs("owner", "wrong")));
  expect(results.filter((r) => r.status === 401)).toHaveLength(5);
  expect(results.filter((r) => r.status === 429)).toHaveLength(15);
  expect(check).toHaveBeenCalledTimes(5);
  check.mockRestore();

  expect((await read(await loginAs("owner"))).status).toBe(429);
});

test("password reset forgets known devices and no raw secret is stored", async () => {
  expect((await read(await loginAs("owner"))).status).toBe(200);
  const device = jar.get("awflow_device")!;
  expect((await sql("select 1 from known_devices where token_hash=$1", [device])).length).toBe(0);
  expect(JSON.stringify(await sql("select bucket from login_attempts"))).not.toContain("owner");

  jar.clear();
  await startSession("admin");
  const result = await read(await patchUser(new Request("http://localhost/api/users/owner", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: "new-password-123" }),
  }), ctx("owner")));
  expect(result.status).toBe(200);
  expect((await sql("select 1 from known_devices where user_id='owner'")).length).toBe(0);
});

test("current-password failures use the same database throttle", async () => {
  await startSession("owner");
  for (let i = 0; i < 5; i++) expect((await read(await password(passwordReq("wrong"), {}))).status).toBe(400);
  expect((await read(await password(passwordReq("wrong"), {}))).status).toBe(429);
  expect((await read(await password(passwordReq("password-12345"), {}))).status).toBe(429);
});

test("IP selection trusts only the configured address from the right", async () => {
  const old = process.env.AWFLOW_TRUST_PROXY;
  try {
    process.env.AWFLOW_TRUST_PROXY = "0";
    await loginAs("ip-zero", "wrong", { "x-forwarded-for": "garbage, 198.51.100.7" });
    expect((await sql<{ ip: string | null }>("select ip from audit_log order by id desc limit 1"))[0].ip).toBeNull();

    process.env.AWFLOW_TRUST_PROXY = "1";
    await loginAs("ip-one", "wrong", { "x-forwarded-for": "203.0.113.99, ::ffff:198.51.100.7" });
    expect((await sql<{ ip: string | null }>("select ip from audit_log order by id desc limit 1"))[0].ip).toBe("198.51.100.7");

    process.env.AWFLOW_TRUST_PROXY = "2";
    await loginAs("ip-two", "wrong", { "x-forwarded-for": "203.0.113.99, [2001:db8::7]:443, 198.51.100.8" });
    expect((await sql<{ ip: string | null }>("select ip from audit_log order by id desc limit 1"))[0].ip).toBe("2001:db8::7");

    process.env.AWFLOW_TRUST_PROXY = "1";
    await loginAs("ip-garbage", "wrong", { "x-forwarded-for": "203.0.113.99, garbage" });
    expect((await sql<{ ip: string | null }>("select ip from audit_log order by id desc limit 1"))[0].ip).toBeNull();
  } finally {
    if (old === undefined) delete process.env.AWFLOW_TRUST_PROXY;
    else process.env.AWFLOW_TRUST_PROXY = old;
  }
});

test("own password change deletes devices and registers the browser again", async () => {
  await startSession("owner");
  await auth.registerKnownDevice("owner");
  const old = jar.get("awflow_device")!;
  const result = await read(await password(new Request("http://localhost/api/me/password", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ current: "password-12345", next: "new-password-123" }),
  }), {}));
  expect(result.status).toBe(200);
  expect(jar.get("awflow_device")).not.toBe(old);
  expect((await sql("select count(*)::int as n from known_devices where user_id='owner'"))[0].n).toBe(1);
});
