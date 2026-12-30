import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import type { SyncRequest } from "../packages/connector/src/protocol";
import { Runner } from "../packages/connector/src/runner";
import { scanWiki, wikiBatch } from "../packages/connector/src/wiki";
import { docHref, nameDocs } from "../src/lib/work-docs";
import { headings, linksIn, resolveCode, resolveLink } from "../src/lib/wiki";
import { wikiDoc, wikiIndex, wikiSearch, syncWiki } from "../src/server/wiki";
import { sql } from "../src/server/db";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const file = (path: string, text: string, mtime: string) => ({ path, sha: hash(text), mtime });

beforeEach(async () => {
  await sql("truncate users, projects cascade");
  await sql("insert into projects (id,name) values ('p','P')");
});

test("pure markdown wiki helpers keep fences and resolve ambiguous wikilinks", () => {
  expect(headings("# ไทย\n```\n# hidden\n```\n# ไทย").map((x) => x.id)).toEqual(["ไทย", "ไทย-1"]);
  expect(linksIn("[A](b.md) [[note|label]] `aidlc/note.md`\n```\n[[hidden]]\n```").map((x) => x.kind)).toEqual(["md", "wiki", "code"]);
  const paths = ["aidlc/one/note.md", "aidlc/two/note.md", "aidlc/two/from.md"];
  expect(resolveLink("[[NOTE]]", "aidlc/two/from.md", paths)).toEqual({ path: "aidlc/two/note.md", hash: null });
  expect(resolveLink("#ไทย", "aidlc/two/from.md", paths)).toEqual({ path: "aidlc/two/from.md", hash: "ไทย" });
});

test("connector scans bounded markdown and server keeps redacted latest copies", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "awflow-wiki-"));
  mkdirSync(path.join(root, "aidlc", "docs"), { recursive: true });
  writeFileSync(path.join(root, "aidlc", "docs", "a.md"), "# A\npassword: secret123");
  writeFileSync(path.join(root, "aidlc", "skip.txt"), "do not read");
  const outside = path.join(root, "outside.md"); writeFileSync(outside, "outside");
  symlinkSync(outside, path.join(root, "aidlc", "out.md"));
  const scan = await scanWiki(root);
  expect(scan.files.map((x) => x.path)).toEqual(["aidlc/docs/a.md"]);
  expect(scan.texts[0].text).not.toContain("secret123");
  await syncWiki("p", "m1", { files: scan.files, skipped: scan.skipped, texts: [] });
  const oldText = { ...file("aidlc/docs/a.md", scan.texts[0].text, scan.files[0].mtime), text: scan.texts[0].text };
  expect((await syncWiki("p", "m1", { files: scan.files, skipped: scan.skipped, texts: [oldText] })).need).toEqual([]);
  const newer = file("aidlc/docs/a.md", "# New\nhello", "2099-01-01T00:00:00.000Z");
  await syncWiki("p", "m2", { files: [newer], skipped: 0, texts: [{ ...newer, text: "# New\nhello" }] });
  expect((await wikiIndex("p")).docs[0].title).toBe("New");
  expect((await wikiDoc("p", "aidlc/docs/a.md")).text).toContain("hello");
  expect((await wikiSearch("p", "hello")).map((x) => x.path)).toEqual(["aidlc/docs/a.md"]);
  await syncWiki("p", "m2", { files: [], skipped: 0, texts: [] });
  expect((await wikiIndex("p")).docs).toHaveLength(1);
});

test("links: the table people rely on", () => {
  const at = (w: string, p: string) => `aidlc/spaces/default/intents/${w}/${p}`;
  const from = at("w1", "inception/user-stories/stories.md"), paths = [from, at("w1", "inception/requirements-analysis/requirements.md"), at("w2", "inception/requirements-analysis/requirements.md"), "aidlc/spaces/default/memory/team.md"];
  const to = (x: string) => resolveLink(x, from, paths);
  expect(to("../requirements-analysis/requirements.md#fr-1")).toEqual({ path: paths[1], hash: "fr-1" });
  expect(to("../requirements-analysis/requirements")?.path).toBe(paths[1]);
  expect(to("/aidlc/spaces/default/memory/team.md")?.path).toBe(paths[3]);
  expect(to("[[requirements]]")?.path).toBe(paths[1]);
  expect(to("[[Team|ทีม]]")?.path).toBe(paths[3]);
  expect(to("[[requirements#ความต้องการ หลัก]]")).toEqual({ path: paths[1], hash: "ความต้องการ-หลัก" });
  expect(to("[[w2/inception/requirements-analysis/requirements]]")?.path).toBe(paths[2]);
  expect(to("[[wrong/requirements]]")).toBeNull();
  for (const bad of ["https://x.test/a.md", "javascript:alert(1)", "../../../../../../../etc/passwd", "%E0%A4%A", "missing.md", "[[]]", ""]) expect(to(bad), bad).toBeNull();
  expect(resolveCode("requirements.md", from, paths)?.path).toBe(paths[1]);
});
test("headings: ids match what people write in links", () => {
  expect(headings("# คำถาม และ คำตอบ\n## **A** `b` [c](d.md) ##\n    # code\n#no\n## A - B\n## x\n## x\n## x-1").map((h) => [h.id, h.line])).toEqual([["คำถาม-และ-คำตอบ", 1], ["a-b-c", 2], ["a---b", 5], ["x", 6], ["x-1", 7], ["x-1-1", 8]]);
  expect(headings("```js\n# a\n``` not closed\n# b\n```\n# c").map((h) => h.text)).toEqual(["c"]);
});
test("links: an unclosed bracket does not hide later links", () => {
  expect(linksIn("open [[ here\n[a](b.md \"t\") [ x [c](<d e.md>) ![i](p.md) `n.md`").map((l) => [l.target, l.line])).toEqual([["b.md", 2], ["d e.md", 2], ["n.md", 2]]);
});
test("hostile text is read in one pass", () => {
  const n = 512 * 1024, t0 = performance.now();
  for (const x of ["[", "[[", "[](", "[ ", "`", "`a", "# ", "#", " ", "[[a]]", "[a](a", "# [a](", "``` ", "\n#"]) { const text = x.repeat(n / x.length); linksIn(text); linksIn(`${text}]`); headings(text); headings(`# ${text}`); }
  expect(performance.now() - t0).toBeLessThan(8000);
});
test("a hostile connector is refused", async () => {
  const ok = file("aidlc/a.md", "x", "2026-01-01T00:00:00Z"), send = (files: unknown[], texts: unknown[] = []) => syncWiki("p", "m1", { files, skipped: 0, texts } as never);
  for (const p of ["/etc/a.md", "aidlc/../a.md", "aidlc/.git/a.md", "aidlc//a.md", "aidlc/a.txt", "aidlc\\a.md", "aidlc/a\0.md", `aidlc/${"a".repeat(500)}.md`, 5]) await expect(send([{ ...ok, path: p }]), String(p)).rejects.toThrow();
  await expect(send([ok], [{ ...ok, text: "other" }])).rejects.toThrow();
  await expect(send([ok], [{ ...ok, path: "aidlc/b.md", text: "x" }])).rejects.toThrow();
  await expect(send(Array.from({ length: 2001 }, (_, i) => ({ ...ok, path: `aidlc/${i}.md` })))).rejects.toThrow();
  expect((await wikiIndex("p")).docs).toEqual([]);
});
test("backlinks, search wildcards and long lines", async () => {
  const text = { "aidlc/a.md": "# A\nsee [[b]]", "aidlc/c.md": "# C\nread `b.md` 100%", "aidlc/b.md": `# B\n${"z".repeat(5000)}ขนส่ง${"z".repeat(5000)}` };
  const texts = Object.entries(text).map(([p, t]) => ({ ...file(p, t, "2026-01-01T00:00:00Z"), text: t }));
  expect((await syncWiki("p", "m1", { files: texts, skipped: 0, texts: [] })).need).toHaveLength(3);
  await syncWiki("p", "m1", { files: texts, skipped: 0, texts });
  expect((await wikiDoc("p", "aidlc/b.md")).backlinks).toEqual([{ path: "aidlc/a.md", title: "A", text: "see [[b]]" }, { path: "aidlc/c.md", title: "C", text: "read `b.md` 100%" }]);
  expect((await wikiSearch("p", "0%")).map((h) => h.path)).toEqual(["aidlc/c.md"]);
  expect(await wikiSearch("p", "a_b")).toEqual([]);
  const [hit] = await wikiSearch("p", "ขนส่ง");
  expect(hit.lines[0].text).toContain("ขนส่ง"); expect(hit.lines[0].text.length).toBeLessThan(210);
  expect((await wikiIndex("p")).docs[0].updatedAt).toBe("2026-01-01T00:00:00.000Z");
});
test("one large file does not block the rest", () => {
  const big = { path: "aidlc/a.md", sha: "", text: "\"".repeat(1.5e6) }, small = { path: "aidlc/b.md", sha: "", text: "x" }, scan = { files: [], skipped: 0, texts: [big, small], cache: new Map() };
  expect(wikiBatch(scan, ["aidlc/a.md", "aidlc/b.md"]).texts).toEqual([big]);
  expect(wikiBatch(scan, ["aidlc/b.md"]).texts).toEqual([small]);
  expect(wikiBatch(scan, []).texts).toEqual([]);
});
test("the connector sends documents once, and an older server is fine", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "awflow-wiki-")), put = (t: string) => writeFileSync(path.join(root, "aidlc", "a.md"), t);
  mkdirSync(path.join(root, "aidlc")); put("# one");
  const got: SyncRequest[] = [], need = [["aidlc/a.md"], [], undefined];
  const r = new Runner({ root, turns: { load: async () => null, save: async () => {} }, sync: async (b) => { got.push(b); return { project: "p", jobs: [], wikiNeed: need[got.length - 1] }; }, report: async () => {}, busy: async () => false, send: vi.fn(), log: () => {} });
  for (let i = 0; i < 4; i++) await r.tick();
  expect(got.map((b) => b.wiki && [b.wiki.files.length, b.wiki.texts.length])).toEqual([[1, 0], [1, 1], undefined, undefined]);
  put("# two!"); await r.tick();
  expect(got[4].wiki?.files).toHaveLength(1);
});
test("a sample project made before this feature gets its documents", async () => {
  await sql("insert into projects (id,name,demo) values ('d','D',true)");
  expect((await wikiIndex("d")).docs.length).toBeGreaterThan(20);
  expect((await wikiIndex("p")).docs).toEqual([]);
});

test("a work's documents are told apart by title or Unit", () => {
  const at = "aidlc/spaces/default/intents/x", ref = (p: string, stage: string) => ({ path: `${at}/${p}`, name: p.split("/").at(-1)!, stage, sha: "a" });
  const docs = [ref("ideation/intent-capture/intent-statement.md", "intent-capture"), ref("construction/cart/functional-design/business-rules.md", "functional-design"), ref("construction/pay/functional-design/business-rules.md", "functional-design"), ref("construction/build-and-test/results.md", "build-and-test")];
  const titles = new Map([[docs[0].path, "ขอบเขตงาน: ตะกร้า"], [docs[1].path, "กติกาของ cart"], [docs[2].path, "Business rules"]]);
  expect(nameDocs(docs, titles, "ตะกร้า").map((d) => [d.title, d.unit])).toEqual([["ขอบเขตงาน", null], ["กติกาของ cart", null], ["Business rules", "pay"], ["results", null]]);
  expect(new URL(docHref("w1", docs[0].path, "ก ข"), "http://x").searchParams.get("doc")).toBe(docs[0].path);
});
