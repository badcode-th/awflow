import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { collectCommits, type UnitManifestInput } from "../packages/connector/src/commits";
import { snapshot } from "../packages/connector/src/snapshot";
import { workUnits } from "../src/server/views";

const tmp = () => mkdtempSync(path.join(tmpdir(), "awflow-commits-"));
const env = (name: string, email: string, date?: string) => ({
  ...process.env,
  GIT_AUTHOR_NAME: name,
  GIT_AUTHOR_EMAIL: email,
  GIT_COMMITTER_NAME: name,
  GIT_COMMITTER_EMAIL: email,
  ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}),
});
const git = (cwd: string, args: string[], variables: Partial<NodeJS.ProcessEnv> = {}) => execFileSync("git", args, { cwd, env: { ...process.env, ...variables }, stdio: "pipe" });
const manifest = (unit: string, value: unknown, startedAt = "2026-12-29T00:00:00.000Z"): UnitManifestInput => ({ unit, path: `aidlc/construction/${unit}/code-generation/source-manifest.json`, fingerprint: JSON.stringify(value), startedAt });

test("collects bounded literal-path commits and uncommitted files safely", async () => {
  const root = tmp();
  git(root, ["init", "-q"]);
  const thai = path.join(root, "src", "Thai file-ไทย.ts");
  mkdirSync(path.dirname(thai), { recursive: true });
  writeFileSync(thai, "one\n");
  mkdirSync(path.join(root, "docs"), { recursive: true });
  writeFileSync(path.join(root, "docs", "readme.md"), "one\n");
  git(root, ["add", "."]);
  git(root, ["commit", "-qm", "old"], env("Old Author", "old@example.test", "2026-12-29T01:00:00Z"));
  writeFileSync(thai, "one\ntwo\n");
  writeFileSync(path.join(root, "docs", "new.txt"), "uncommitted\n");
  git(root, ["add", "src/Thai file-ไทย.ts", "docs/readme.md"]);
  git(root, ["commit", "-qm", "password: hunter2hunter2"], env("Thai Author", "author@example.test", "2026-12-29T12:00:00Z"));
  writeFileSync(thai, "one\ntwo\nthree\n");

  const fsmon = path.join(root, "touch-fsmonitor.sh"), marker = path.join(root, "fsmonitor-ran");
  writeFileSync(fsmon, `#!/bin/sh\ntouch '${marker}'\n`);
  chmodSync(fsmon, 0o755);
  git(root, ["config", "core.fsmonitor", fsmon]);
  const value = { stage: "code-generation", unit: "api", version: 1, writes: [
    { path: "src/Thai file-ไทย.ts" }, { path: "docs/" }, { path: "other.txt", repo: "other-repo" },
    { path: ":(glob)**/*.ts" }, { path: "../outside" },
  ] };
  const found = await collectCommits(root, [manifest("api", value)]);
  const result = found.get("api")!;
  expect(result.commits).toHaveLength(2);
  expect(result.commits[0]).toMatchObject({ author: "Thai Author", files: expect.arrayContaining(["src/Thai file-ไทย.ts"]) });
  expect(result.commits[0].subject).not.toContain("hunter2");
  expect(result.commits[0].sha).toMatch(/^[0-9a-f]{40}$/);
  expect(result.uncommitted).toContain("src/Thai file-ไทย.ts");
  expect(result.uncommitted).toContain("docs/new.txt");
  expect(existsSync(marker)).toBe(false);
});

test("does not fail for a repository without commits or a non-repository", async () => {
  const empty = tmp(), outside = tmp();
  git(empty, ["init", "-q"]);
  await expect(collectCommits(empty, [manifest("empty", { writes: [{ path: "file.txt" }] })])).resolves.toEqual(new Map());
  await expect(collectCommits(outside, [manifest("outside", { writes: [{ path: "file.txt" }] })])).resolves.toEqual(new Map());
});

test("refreshes after HEAD changes and never accepts more than twenty commits", async () => {
  const root = tmp();
  git(root, ["init", "-q"]);
  const file = path.join(root, "file.txt");
  writeFileSync(file, "0\n");
  git(root, ["add", "file.txt"]);
  git(root, ["commit", "-qm", "zero"], env("Author", "author@example.test", "2026-12-29T00:00:01Z"));
  const input = manifest("unit", { writes: [{ path: "file.txt" }] });
  const first = await collectCommits(root, [input]);
  writeFileSync(file, "1\n");
  git(root, ["add", "file.txt"]);
  git(root, ["commit", "-qm", "one"], env("Author", "author@example.test", "2026-12-29T00:00:02Z"));
  const second = await collectCommits(root, [input]);
  expect(second.get("unit")?.commits[0].subject).toBe("one");
  expect(first.get("unit")?.commits[0].subject).toBe("zero");
  const tooMany = await collectCommits(root, [manifest("bad", { writes: Array.from({ length: 201 }, (_, i) => ({ path: `file-${i}.txt` })) })]);
  expect(tooMany.get("bad")).toEqual({ commits: [], uncommitted: [] });
});

test("server fills missing commit fields and drops malformed machine values", () => {
  const sha = "a".repeat(40);
  const units = workUnits([
    { name: "old", dependsOn: [], stages: [] },
    { name: "bad", dependsOn: [], stages: [], commits: new Array(21).fill({}), uncommitted: [":(bad)"] },
    { name: "good", dependsOn: [], stages: [], commits: [{ sha, subject: "password: secret", author: "Name", at: "2026-12-29T00:00:00Z", files: ["src/file.ts"] }] },
  ]);
  expect(units[0]).toMatchObject({ commits: [], uncommitted: [] });
  expect(units[1]).toMatchObject({ commits: [], uncommitted: [] });
  expect(units[2]).toMatchObject({ commits: [{ sha, subject: "password: [ปิดบัง]", author: "Name" }], uncommitted: [] });
});

test("--no-commits omits both fields from the connector snapshot", async () => {
  const root = tmp();
  cpSync(path.join(import.meta.dirname, "../packages/reader/demo/workspace"), root, { recursive: true });
  const record = path.join(root, "aidlc/spaces/default/intents/261115-offline-sync");
  mkdirSync(path.join(record, "inception/units-generation"), { recursive: true });
  writeFileSync(path.join(record, "inception/units-generation/unit-of-work-dependency.md"), "```yaml\nunits:\n  - name: api\n```\n");
  mkdirSync(path.join(record, "construction/api/code-generation"), { recursive: true });
  writeFileSync(path.join(record, "construction/api/code-generation/source-manifest.json"), JSON.stringify({ writes: [{ path: "src/api.ts" }] }));
  const work = (await snapshot(root, { commits: false })).works.find((item) => item.dir === "261115-offline-sync")!;
  expect(work.units[0]).not.toHaveProperty("commits");
  expect(work.units[0]).not.toHaveProperty("uncommitted");
});

test("an author name that is an e-mail address is shortened, and the commit is still shown", async () => {
  const root = tmp();
  git(root, ["init", "-q"]);
  writeFileSync(path.join(root, "a.ts"), "1");
  git(root, ["add", "."]);
  git(root, ["commit", "-qm", "one"], env("somchai@example.com", "somchai@example.com"));
  const { commits } = (await collectCommits(root, [manifest("u1", { writes: [{ path: "a.ts" }] })])).get("u1")!;
  expect(commits).toMatchObject([{ author: "somchai", subject: "one", files: ["a.ts"] }]);
  expect(workUnits([{ name: "u1", dependsOn: [], stages: [], commits, uncommitted: [] }])[0].commits).toHaveLength(1);
});
