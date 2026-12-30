import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { readPush } from "../packages/connector/src/chat-git";
import { mergeOf } from "../packages/connector/src/pushes";
import { findRepos, webBase } from "../packages/connector/src/repos";
import { snapshot } from "../packages/connector/src/snapshot";
import { branchUrl, commitUrl, findRequestUrl, requestUrl } from "../src/lib/git-links";
import { gitRows } from "../src/lib/work-git";
import { cleanRepos, commitLink, workGit } from "../src/server/repos";
import { workUnits } from "../src/server/views";

afterEach(() => vi.unstubAllEnvs());
const tmp = (n: string) => mkdtempSync(path.join(tmpdir(), `awflow-${n}-`));
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=Dev", "-c", "user.email=dev@example.test", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();
const put = (file: string, text: string) => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); };
/** repo ที่ push ไปโฟลเดอร์ในเครื่องได้ แต่ที่อยู่ remote เป็นของเว็บ */
function repo(dir: string, url: string) {
  const bare = tmp("bare");
  git(bare, "init", "-q", "--bare");
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  git(dir, "remote", "add", "origin", url);
  git(dir, "config", "remote.origin.pushurl", bare);
  return { commit(file: string, text: string, message: string) { put(path.join(dir, file), text); git(dir, "add", file); git(dir, "commit", "-qm", message); return git(dir, "rev-parse", "HEAD"); }, push: (b: string) => git(dir, "push", "-q", "origin", b) };
}

test("web addresses never carry credentials, and unknown shapes give no link", () => {
  for (const [from, to] of [
    ["https://oauth2:glpat-abcdefghijklmnop@gitlab.example.com/shop/team/web.git", "https://gitlab.example.com/shop/team/web"],
    ["https://user@gitlab.example.com:8443/shop/web/", "https://gitlab.example.com:8443/shop/web"],
    ["https://a:p@ss@gitlab.example.com/shop/web.git", "https://gitlab.example.com/shop/web"],
    ["http://gitlab.internal/shop/web.git?token=x", "http://gitlab.internal/shop/web"],
    ["git@gitlab.example.com:shop/web.git", "https://gitlab.example.com/shop/web"],
    ["ssh://git@gitlab.example.com:2222/shop/web.git", "https://gitlab.example.com/shop/web"],
    ["git@github.com:acme/app.git", "https://github.com/acme/app"],
    ["work:shop/web.git", null], ["/srv/git/web.git", null], ["../web.git", null], ["C:\\git\\web", null], ["file:///srv/web.git", null], ["https://gitlab.example.com/web", null],
  ] as const) expect(webBase(from), from).toBe(to);
});

test("links for GitLab, GitHub and an unknown host", () => {
  const lab = { web: "https://gitlab.example.com/shop/web", host: "gitlab" as const }, hub = { web: "https://github.com/acme/app", host: "github" as const };
  expect([commitUrl(lab, "abc"), branchUrl(lab, "feat/a#1"), requestUrl(lab, 41), findRequestUrl(lab, "feat/a")]).toEqual([`${lab.web}/-/commit/abc`, `${lab.web}/-/tree/feat/a%231`, `${lab.web}/-/merge_requests/41`, `${lab.web}/-/merge_requests?scope=all&state=all&source_branch=feat%2Fa`]);
  expect([commitUrl(hub, "abc"), branchUrl(hub, "feat/a"), requestUrl(hub, 7)]).toEqual([`${hub.web}/commit/abc`, `${hub.web}/tree/feat/a`, `${hub.web}/pull/7`]);
  expect(commitUrl({ web: lab.web, host: null }, "abc")).toBeNull();
});

test("reads git push output, GitLab's answer and ignores rejected refs", () => {
  const r = readPush(["remote: ", "remote: View merge request for feat/cart:", "remote:   https://gitlab.example.com/shop/web/-/merge_requests/41", "remote: ", "To gitlab.example.com:shop/web.git", "   1111111..2222222  feat/cart -> feat/cart", " * [new branch]      HEAD -> feat/new", " * [new tag]         v1 -> v1", " ! [rejected]        main -> main (fetch first)", "error: failed", "   3333333..4444444  x -> x"].join("\n"), null);
  expect(r.pushes.map((p) => [p.branch, p.from, p.sha])).toEqual([["feat/cart", "1111111", "2222222"], ["feat/new", null, null]]);
  expect(r.requests).toEqual([{ url: "https://gitlab.example.com/shop/web/-/merge_requests/41", number: 41, branch: "feat/cart", at: null }]);
});

test("merge messages name a request only for this repo", () => {
  const lab = { web: "https://gitlab.example.com/shop/web", host: "gitlab" as const }, hub = { web: "https://github.com/acme/app", host: "github" as const };
  expect(mergeOf(lab, "Merge branch 'feat/a' into 'main'", "A\n\nSee merge request shop/web!41")).toEqual({ number: 41, branch: "feat/a" });
  expect(mergeOf(lab, "Merge branch 'feat/a' into 'main'", "See merge request other/web!41")).toBeNull();
  expect(mergeOf(hub, "Merge pull request #7 from acme/feat/a", "")).toEqual({ number: 7, branch: "feat/a" });
  expect(mergeOf(hub, "Add cart (#8)", "")).toEqual({ number: 8, branch: null });
});

test("documents and several code repos, from the AI-DLC list and from disk", async () => {
  const root = tmp("ws");
  repo(root, "https://bot:secret-token-value@gitlab.example.com/shop/docs.git");
  put(path.join(root, "aidlc/repos.json"), `{ // comment\n "repos": [{"name":"web"},{"name":"api","path":"../${path.basename(root)}-api"},{"name":"later","url":"git@github.com:acme/later.git"}] }`);
  repo(path.join(root, "web"), "git@gitlab.example.com:shop/web.git");
  repo(`${root}-api`, "https://code.example.com/shop/api.git");
  const found = await findRepos(root);
  expect(found.map((r) => [r.name, r.docs, r.code, r.state, r.web, r.host])).toEqual([
    [path.basename(root), true, false, "ok", "https://gitlab.example.com/shop/docs", "gitlab"],
    ["web", false, true, "ok", "https://gitlab.example.com/shop/web", "gitlab"],
    ["api", false, true, "ok", "https://code.example.com/shop/api", null],
    ["later", false, true, "missing", "https://github.com/acme/later", "github"],
  ]);
  const one = tmp("one");
  repo(one, "git@github.com:acme/app.git"); mkdirSync(path.join(one, "aidlc"));
  expect((await findRepos(one)).map((r) => [r.docs, r.code, r.path])).toEqual([[true, true, "."]]);
});

test("repos beside aidlc/ are found on disk when AI-DLC has no list", async () => {
  const plain = tmp("plain");
  mkdirSync(path.join(plain, "aidlc")); repo(path.join(plain, "svc"), "git@github.com:acme/svc.git");
  expect((await findRepos(plain)).map((r) => [r.name, r.docs, r.code, r.state])).toEqual([[path.basename(plain), true, false, "no-git"], ["svc", false, true, "ok"]]);
});

const CHAT = "11111111-2222-4333-8444-555555555555";
function project() {
  const root = tmp("push"), dir = "261115-offline-sync", record = path.join(root, "aidlc/spaces/default/intents", dir);
  cpSync(path.join(import.meta.dirname, "../packages/reader/demo/workspace"), root, { recursive: true });
  put(path.join(root, "aidlc/repos.json"), JSON.stringify({ repos: [{ name: "web" }] }));
  put(path.join(record, "inception/units-generation/unit-of-work-dependency.md"), "```yaml\nunits:\n  - name: cart\n```\n");
  put(path.join(record, "construction/cart/code-generation/source-manifest.json"), JSON.stringify({ writes: [{ repo: "web", path: "src/cart.ts" }] }));
  put(path.join(root, `aidlc/.aidlc-engine/sessions/${CHAT}.binding.json`), JSON.stringify({ space: "default", intent: dir, boundAt: "2026-12-29T00:00:00Z" }));
  const home = tmp("claude");
  vi.stubEnv("CLAUDE_CONFIG_DIR", home); vi.stubEnv("AWFLOW_HOME", tmp("home"));
  const chat = (rows: unknown[]) => put(path.join(home, "projects/p", `${CHAT}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(""));
  return { root, dir, chat };
}
const run = (id: string, command: string, output: string) => [
  { type: "assistant", timestamp: "2026-12-29T01:00:00Z", message: { role: "assistant", content: [{ type: "tool_use", id, name: "Bash", input: { command } }] } },
  { type: "user", timestamp: "2026-12-29T01:00:05Z", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: output }] } },
];

test("a branch the agent pushed carries its commits and merge request, and unpushed commits get no link", async () => {
  const p = project(), web = repo(path.join(p.root, "web"), "git@gitlab.example.com:shop/web.git");
  web.commit("README.md", "1", "start"); web.push("main");
  git(path.join(p.root, "web"), "checkout", "-qb", "feat/cart");
  const pushed = web.commit("src/cart.ts", "1", "add cart"); web.push("feat/cart");
  const local = web.commit("src/cart.ts", "2", "not yet");
  p.chat([
    { type: "assistant", timestamp: "2026-12-29T00:59:00Z", message: { role: "assistant", content: [{ type: "text", text: "see https://gitlab.example.com/shop/web/-/merge_requests/999" }] } },
    ...run("t1", "git push -u origin feat/cart", "To gitlab.example.com:shop/web.git\n * [new branch]      feat/cart -> feat/cart"),
    ...run("t2", "glab mr create --source-branch feat/cart --fill", "Creating merge request\nhttps://gitlab.example.com/shop/web/-/merge_requests/41\n"),
    ...run("t3", "git push", "To gitlab.example.com:other/thing.git\n   1111111..2222222  main -> main"),
  ]);
  const scan = await snapshot(p.root), w = scan.works.find((x) => x.dir === p.dir)!;
  expect(w.units[0].commits.map((c) => [c.sha, c.repo, c.pushed])).toEqual(expect.arrayContaining([[local, "web", false], [pushed, "web", true]]));
  expect(w.pushes).toMatchObject([{ repo: "web", branch: "feat/cart", source: "chat", merged: false, sha: pushed, commits: [{ sha: pushed, subject: "add cart" }] }]);
  expect(w.requests).toEqual([{ repo: "web", number: 41, branch: "feat/cart", merged: false }]);
  expect(scan.works.filter((x) => x.dir !== p.dir).flatMap((x) => x.pushes)).toEqual([]);

  const repos = new Map(cleanRepos(scan.repos).map((r) => [r.name, r]));
  const units = workUnits(w.units, repos)[0].commits;
  expect(units.find((c) => c.sha === pushed)!.url).toBe(`https://gitlab.example.com/shop/web/-/commit/${pushed}`);
  expect(units.find((c) => c.sha === local)!.url).toBeNull();
  expect(workGit(w, repos)).toMatchObject({ pushes: [{ url: "https://gitlab.example.com/shop/web/-/tree/feat/cart" }], requests: [{ url: "https://gitlab.example.com/shop/web/-/merge_requests/41" }] });

  const off = await snapshot(p.root, { commits: false });
  expect(off.repos.map((r) => r.web)).toEqual([null, null]);
  expect(off.works[0]).not.toHaveProperty("pushes");
});

test("work merged on GitLab is found from the merge commit, without any chat", async () => {
  const p = project(), dir = path.join(p.root, "web"), web = repo(dir, "https://gitlab.example.com/shop/web.git");
  web.commit("README.md", "1", "start");
  git(dir, "checkout", "-qb", "feat/cart");
  const sha = web.commit("src/cart.ts", "1", "add cart");
  git(dir, "checkout", "-q", "main");
  git(dir, "merge", "-q", "--no-ff", "feat/cart", "-m", "Merge branch 'feat/cart' into 'main'", "-m", "See merge request shop/web!41");
  web.push("main"); git(dir, "branch", "-qD", "feat/cart");
  const w = (await snapshot(p.root)).works.find((x) => x.dir === p.dir)!;
  expect(w.requests).toEqual([{ repo: "web", number: 41, branch: "feat/cart", merged: true }]);
  expect(w.pushes).toMatchObject([{ branch: "main", source: "git", merged: true, commits: [{ sha }] }]);
});

test("the server drops unsafe addresses and names from a machine", () => {
  const r = (web: unknown, name = "x") => cleanRepos([{ name, path: ".", docs: true, code: true, state: "ok", web, host: "gitlab", branch: "main" }])[0];
  for (const bad of ["javascript:alert(1)//a/b", "https://u:p@gitlab.example.com/a/b", "https://gitlab.example.com/a/b?x=1", "https://gitlab.example.com/a/b\" onclick=", 5]) expect(r(bad)).toMatchObject({ web: null, host: null });
  const repos = new Map([["x", r("https://gitlab.example.com/a/b")]]);
  expect(workGit({ pushes: [{ repo: "x", branch: "a b" }, { repo: "x", branch: "../x" }] as never, requests: [{ repo: "x", number: "1/../../evil" }, { repo: "x", number: -1 }] as never }, repos)).toEqual({ pushes: [], requests: [] });
  expect(workGit({}, repos).pushes).toBeNull();
  expect(commitLink({ sha: "a".repeat(40) }, repos)).toBeNull();
});

test("each branch is one row with its request, and a reopened branch stays unmerged", () => {
  const repos = new Map(["web", "api"].map((n) => [n, { web: `https://gitlab.example.com/shop/${n}`, host: "gitlab" as const }]));
  const push = (repo: string, branch: string, merged = false) => ({ repo, branch, sha: null, at: null, source: "git" as const, merged, commits: [] });
  const { pushes, requests } = workGit({ pushes: [push("web", "a", true), push("api", "a"), push("web", "main", true)], requests: [{ repo: "web", number: 1, branch: "a", merged: true }, { repo: "web", number: 2, branch: "a", merged: false }, { repo: "web", number: 3, branch: "b", merged: true }] }, repos);
  expect(gitRows(pushes!, requests).map((r) => [r.repo, r.branch, r.requests.map((x) => x.number), r.merged])).toEqual([["web", "a", [1, 2], false], ["api", "a", [], false], ["web", "main", [], true], ["web", "b", [3], true]]);
  const many = Array.from({ length: 60 }, (_, i) => push("web", `feat/${i}`));
  expect(workGit({ pushes: many }, repos).pushes).toHaveLength(60);
});
