import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: (name: string, value: string) => jar.set(name, value), delete: (name: string) => jar.delete(name) })) }));

import { CONTEXT_DIR, RULE_FILE, runContext } from "../packages/connector/src/context";
import { validBranch, validRepoUrl, type ContextRepo } from "../packages/connector/src/context-list";
import { hashPassword, sha256, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import { GET as connectorContext } from "@/app/api/connector/context/route";
import { GET, PATCH } from "@/app/api/projects/[id]/context/route";

const req = (method: string, body?: unknown, token?: string) => new Request("http://localhost/api/x", { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
const ctx = { params: Promise.resolve({ id: "p" }) };
const change = (name: string | null, repo: unknown) => PATCH(req("PATCH", { name, repo }), ctx);
const list = async () => (await (await GET(req("GET"), ctx)).json()) as (ContextRepo & { web: string | null })[];
const forMachine = async () => ((await (await connectorContext(req("GET", undefined, "tok"), {})).json()) as { repos: ContextRepo[] }).repos;
const tmp = (n: string) => mkdtempSync(path.join(tmpdir(), `awflow-${n}-`));
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Dev", "-c", "user.email=dev@example.test", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects cascade");
  await sql("insert into users (id,username,name,password_hash) values ('admin','admin','Admin',$1),('ba','ba','BA',$1),('out','out','Out',$1)", [await hashPassword("password-12345")]);
  await sql("insert into projects (id,name) values ('p','One'),('p2','Two')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','admin',true,'[]'),('p','ba',false,'[]')");
  await sql("insert into machines (id,project_id,name,token_hash,owner_id) values ('m','p','Mac',$1,'admin'),('m2','p2','Mac2',$2,'admin')", [sha256("tok"), sha256("tok2")]);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

test("only plain https and ssh addresses are accepted", () => {
  for (const ok of ["https://gitlab.example.com/shop/api.git", "https://gitlab.example.com:8443/a/b/c", "git@gitlab.example.com:shop/api.git", "ssh://git@gitlab.example.com:2222/shop/api.git", "work:shop/api.git"]) expect(validRepoUrl(ok), ok).toBe(true);
  for (const bad of ["https://user:pass@gitlab.example.com/a/b", "https://token@gitlab.example.com/a/b", "http://gitlab.example.com/a/b", "file:///etc", "/srv/git/a", "../a", "ext::sh -c id", "ext::sh", "--upload-pack=id", "-oProxyCommand=id:a/b", "ssh://-oProxyCommand=id/a", "git@host:a b", "git@host:../a", "https://h/a?token=x", "https://h/a\nb", 1, null]) expect(validRepoUrl(bad), String(bad)).toBe(false);
  for (const ok of ["main", "release/1.2", "feat/a#1"]) expect(validBranch(ok), ok).toBe(true);
  for (const bad of ["-x", "a..b", "a b", "a:b", "a/", "@{u}", "+main"]) expect(validBranch(bad), bad).toBe(false);
});

test("the list belongs to one project: admins change it, members read it, other projects do not get it", async () => {
  await startSession("admin");
  expect((await change(null, { url: " git@gitlab.example.com:shop/api.git ", branch: "", note: "สัญญา API" })).status).toBe(200);
  expect((await change(null, { url: "https://gitlab.example.com/shop/api" })).status).toBe(409);
  expect((await change(null, { url: "git@gitlab.example.com:pay/api.git", branch: "develop" })).status).toBe(200);
  expect((await change(null, { url: "https://x:secret-value@gitlab.example.com/a/b" })).status).toBe(400);
  expect(await list()).toEqual([
    { name: "api", url: "git@gitlab.example.com:shop/api.git", branch: null, note: "สัญญา API", web: "https://gitlab.example.com/shop/api" },
    { name: "pay-api", url: "git@gitlab.example.com:pay/api.git", branch: "develop", note: null, web: "https://gitlab.example.com/pay/api" },
  ]);
  expect((await forMachine()).map((r) => [r.name, r.note])).toEqual([["api", "สัญญา API"], ["pay-api", null]]);
  expect(await (await connectorContext(req("GET", undefined, "tok2"), {})).json()).toEqual({ repos: [] });
  await sql("update machines set accepts='choices' where id='m'");
  expect((await forMachine())[0].note).toBeNull();
  expect((await change("pay-api", { url: "git@gitlab.example.com:pay/api.git", branch: "main" })).status).toBe(200);
  expect((await change("api", null)).status).toBe(200);
  expect((await list()).map((r) => [r.name, r.branch])).toEqual([["pay-api", "main"]]);
  expect((await sql<{ action: string }>("select action from audit_log where project_id='p' order by id desc limit 5")).map((r) => r.action)).toEqual(["context_repo_removed", "context_repo_saved", "context_repo_saved", "context_repo_saved"]);

  jar.clear(); await startSession("ba");
  expect(await list()).toHaveLength(1);
  expect((await change("pay-api", null)).status).toBe(403);
  jar.clear(); await startSession("out");
  expect((await GET(req("GET"), ctx)).status).toBe(404);
  expect((await connectorContext(req("GET", undefined, "nope"), {})).status).toBe(401);
});

/** เครื่องที่ https://git.example.test ชี้ไปโฟลเดอร์ในเครื่อง จึงทดสอบ git จริงได้โดยไม่ต่อเน็ต */
function machine() {
  const home = tmp("home"), server = tmp("server"), root = tmp("root"), work = path.join(server, "api");
  writeFileSync(path.join(home, ".gitconfig"), `[url "file://${server}/"]\n\tinsteadOf = https://git.example.test/\n`);
  vi.stubEnv("HOME", home); vi.stubEnv("XDG_CONFIG_HOME", home);
  mkdirSync(work); mkdirSync(path.join(root, "aidlc")); git(work, "init", "-q", "-b", "main");
  const commit = (file: string, text: string) => { writeFileSync(path.join(work, file), text); git(work, "add", "."); git(work, "commit", "-qm", "x"); };
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const run = (repos: unknown) => { vi.stubGlobal("fetch", vi.fn(async () => Response.json({ repos }))); return runContext(root, { url: "http://web", token: "tok", name: "Mac" }); };
  return { root, work, commit, run, log, at: (...p: string[]) => path.join(root, CONTEXT_DIR, ...p) };
}
const api = { name: "api", url: "https://git.example.test/api", branch: null, note: "API contract" };

test("pulls with real git, updates, follows a branch change and never overwrites local edits", async () => {
  const m = machine();
  symlinkSync("/etc/hosts", path.join(m.work, "link"));
  m.commit("a.md", "one");
  expect(await m.run([api])).toMatchObject([{ problem: null, sha: git(m.work, "rev-parse", "HEAD") }]);
  expect(readFileSync(m.at("api/a.md"), "utf8")).toBe("one");
  expect(lstatSync(m.at("api/link")).isSymbolicLink()).toBe(false);
  expect(readFileSync(path.join(m.root, ".awflow/.gitignore"), "utf8")).toBe("*\n");
  const rule = readFileSync(path.join(m.root, RULE_FILE), "utf8");
  expect(rule).toContain("- `.awflow/context/api/`: API contract"); expect(rule).not.toContain("git.example.test");

  m.commit("a.md", "two");
  expect(await m.run([api])).toMatchObject([{ problem: null }]);
  expect(readFileSync(m.at("api/a.md"), "utf8")).toBe("two");
  git(m.work, "checkout", "-qb", "next"); m.commit("a.md", "three"); git(m.work, "checkout", "-q", "main");
  expect(await m.run([{ ...api, branch: "next" }])).toMatchObject([{ problem: null }]);
  expect(readFileSync(m.at("api/a.md"), "utf8")).toBe("three");

  writeFileSync(m.at("api/a.md"), "mine");
  expect((await m.run([api]))[0].problem).toBeTruthy();
  expect(readFileSync(m.at("api/a.md"), "utf8")).toBe("mine");
});

test("one repo that fails does not stop the others, and an emptied list removes only awflow's rule file", async () => {
  const m = machine(); m.commit("a.md", "one");
  mkdirSync(m.at("mine"), { recursive: true }); writeFileSync(m.at("mine/x"), "keep");
  const out = await m.run([{ ...api, name: "gone", url: "https://git.example.test/gone" }, { ...api, name: "mine" }, api]);
  expect(out.map((r) => [r.repo.name, Boolean(r.problem)])).toEqual([["gone", true], ["mine", true], ["api", false]]);
  expect(readFileSync(m.at("mine/x"), "utf8")).toBe("keep");
  expect(await m.run([])).toEqual([]);
  expect(existsSync(path.join(m.root, RULE_FILE))).toBe(false);
  expect(existsSync(m.at("api/a.md"))).toBe(true);
  writeFileSync(path.join(m.root, RULE_FILE), "team rule");
  await expect(m.run([api])).rejects.toThrow();
  expect(readFileSync(path.join(m.root, RULE_FILE), "utf8")).toBe("team rule");
});

test("a bad list from the server, or a folder that is a symlink, writes nothing outside", async () => {
  const m = machine(), outside = tmp("outside"); m.commit("a.md", "one");
  for (const bad of [{ ...api, name: "../x" }, { ...api, url: "ext::sh -c id" }, { ...api, branch: "--upload-pack=id" }, { ...api, note: "a\nb" }]) await expect(m.run([bad])).rejects.toThrow();
  mkdirSync(path.dirname(m.at("api")), { recursive: true }); symlinkSync(outside, m.at("api"));
  expect((await m.run([api]))[0].problem).toBeTruthy();
  expect(existsSync(path.join(outside, ".git"))).toBe(false);
});
