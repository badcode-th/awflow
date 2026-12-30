/** repo เอกสารกับ repo โค้ดของโปรเจกต์ อ่านจาก aidlc/repos.json ของ AI-DLC และจาก git บนเครื่อง */
import { readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import type { SnapshotRepo } from "./protocol";
import { tryGit } from "./git";

const MAX_REPOS = 100, CACHE_MS = 30_000;

/** ที่อยู่หน้าเว็บของ repo ตัดชื่อผู้ใช้ รหัสผ่าน และ token ออกเสมอ อ่านไม่ได้เป็น null */
export function webBase(address: string): string | null {
  const value = address.trim();
  const url = /^(https?|ssh|git):\/\/(?:[^/@]*@)*([^/:@]+)(?::(\d+))?\/(.+)$/i.exec(value);
  const scp = url ? null : /^(?:[^@/\\\s]+@)?([^/\\:@\s]{2,}):(?!\/\/)(.+)$/.exec(value);
  const web = Boolean(url && /^https?$/i.test(url[1]));
  const host = (url?.[2] ?? scp?.[1] ?? "").toLowerCase(), port = web && url?.[3] ? `:${url[3]}` : "";
  const parts = (url?.[4] ?? scp?.[2] ?? "").split(/[?#]/)[0].replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").split("/");
  // ชื่อย่อใน ~/.ssh/config ไม่ใช่ชื่อเว็บจริง จึงทำลิงก์ให้ไม่ได้
  if (!/^[a-z0-9.-]+$/.test(host) || (!web && !host.includes("."))) return null;
  if (parts.length < 2 || !parts.every((p) => /^[\w.~-]+$/.test(p) && p !== "." && p !== "..")) return null;
  return `${url?.[1].toLowerCase() === "http" ? "http" : "https"}://${host}${port}/${parts.join("/")}`;
}

export interface LocalRepo extends SnapshotRepo { dir: string; remote: string | null; main: string | null; root: boolean }
interface Listed { name: string; path?: string; url?: string; branch?: string }

async function readList(file: string): Promise<Listed[] | null> {
  try {
    if (!(await stat(file)).isFile()) return null;
    const text = (await readFile(file, "utf8")).replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s: string | undefined) => s ?? "");
    const rows = (JSON.parse(text) as { repos?: unknown }).repos;
    if (!Array.isArray(rows)) return null;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    return rows.filter((r) => str(r?.name) && !/[\\/\0]/.test(r.name) && r.name !== "..").slice(0, MAX_REPOS).map((r) => ({ name: r.name, path: str(r.path), url: str(r.url), branch: str(r.branch) }));
  } catch { return null; }
}
async function listed(root: string): Promise<Listed[]> {
  const rows = (await readList(path.join(root, "aidlc", "repos.json"))) ?? (await readList(path.join(root, "repos.json"))) ?? [];
  // repos.local.json เป็นที่อยู่เฉพาะเครื่องนี้ แก้ได้เฉพาะ repo ที่มีในรายการแล้ว
  const own = (await readList(path.join(root, "aidlc", "repos.local.json"))) ?? [];
  return rows.map((r) => { const o = own.find((x) => x.name === r.name); return { name: r.name, path: o?.path ?? r.path, url: o?.url ?? r.url, branch: o?.branch ?? r.branch }; });
}
const isDir = (p: string) => stat(p).then((s) => s.isDirectory(), () => false);
const real = (p: string) => realpath(p).catch(() => path.resolve(p));
const topOf = async (dir: string) => ((await isDir(dir)) && (await tryGit(dir, ["rev-parse", "--show-toplevel"]))) || null;

async function describe(root: string, name: string, dir: string, o: { docs: boolean; code: boolean; root: boolean; url?: string; branch?: string }): Promise<LocalRepo> {
  const there = await isDir(dir);
  const [top, head, remotes] = there ? await Promise.all([topOf(dir), tryGit(dir, ["symbolic-ref", "--short", "-q", "HEAD"]), tryGit(dir, ["remote", "-v"])]) : [null, "", ""];
  // โฟลเดอร์ที่ไม่ใช่ repo ของตัวเอง แต่อยู่ใน repo อื่น ไม่นับว่าใช้ Git
  const mine = top && (o.root || o.docs || await real(top) === await real(dir)) ? dir : null;
  const branch = (mine && head) || null;
  let remote: string | null = null, main: string | null = null, address = o.url ?? "";
  if (mine) {
    const urls = new Map([...remotes.matchAll(/^(\S+)\t(.+) \(fetch\)/gm)].map((m) => [m[1], m[2]]));
    const tracked = branch && urls.size > 1 ? await tryGit(mine, ["config", "--get", `branch.${branch}.remote`]) : "";
    remote = [tracked, "origin", [...urls.keys()][0]].find((r) => r && urls.has(r)) || null;
    if (remote) {
      address = urls.get(remote)!;
      const at = `refs/remotes/${remote}/`, names = [...new Set([o.branch, "main", "master"])].filter((b) => b !== undefined);
      const refs = new Map((await tryGit(mine, ["for-each-ref", "--format=%(refname) %(symref)", ...["HEAD", ...names].map((b) => at + b)])).split("\n").map((l) => l.split(" ") as [string, string]));
      main = refs.get(`${at}HEAD`)?.slice(at.length) || names.find((b) => refs.has(at + b)) || null;
    }
  }
  const web = webBase(address), host = web ? new URL(web).hostname : "";
  // GitLab ที่ติดตั้งเองอาจใช้ชื่อเว็บอะไรก็ได้ จึงดูไฟล์ CI ของ GitLab ด้วย
  const kind = !web ? null : /(^|\.)github\./.test(host) ? "github" as const : /gitlab/.test(host) || (mine && await stat(path.join(top!, ".gitlab-ci.yml")).catch(() => null)) ? "gitlab" as const : null;
  return { name, path: (path.relative(root, dir) || ".").replaceAll("\\", "/"), docs: o.docs, code: o.code, state: mine ? "ok" : there ? "no-git" : "missing", web, host: kind, branch, dir, remote, main, root: o.root };
}

const cache = new Map<string, { at: number; key: string; repos: LocalRepo[] }>();

/** named คือชื่อ repo ที่ AI-DLC บันทึกไว้กับงาน ใช้เมื่อไม่มี repos.json */
export async function findRepos(root: string, named: string[] = []): Promise<LocalRepo[]> {
  const list = await listed(root), key = JSON.stringify([list, named]), old = cache.get(root);
  if (old && old.key === key && Date.now() - old.at < CACHE_MS) return old.repos;
  const rootReal = await real(root), rows = new Map<string, Listed & { dir: string }>();
  let rootCode = false;
  const add = async (r: Listed) => {
    const dir = path.resolve(root, (r.path ?? r.name).replaceAll("\\", "/"));
    if (await real(dir) === rootReal) rootCode = true;
    else if (rows.size < MAX_REPOS && !rows.has(r.name)) rows.set(r.name, { ...r, dir });
  };
  for (const r of list) await add(r);
  for (const name of named) if (!/[\\/\0]/.test(name) && name !== ".." && name !== "") await add({ name });
  if (!rows.size && !rootCode) for (const e of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules" && e.name !== "aidlc" && await stat(path.join(root, e.name, ".git")).catch(() => null)) await add({ name: e.name });
  }
  const docsDir = path.join(root, "aidlc"), [top, docsTop] = await Promise.all([topOf(root), topOf(docsDir)]);
  // aidlc/ อาจเป็น repo ของตัวเองที่วางไว้ข้างโค้ด
  const apart = Boolean(docsTop && docsTop !== top);
  const own = path.basename(rootReal), docsName = apart ? path.basename(docsTop!) : "", jobs: (() => Promise<LocalRepo>)[] = [];
  if (apart) jobs.push(() => describe(root, docsName, docsDir, { docs: true, code: false, root: false }));
  if (!apart || rootCode || !rows.size) jobs.push(() => describe(root, rows.has(own) || docsName === own ? `${own} (.)` : own, root, { docs: !apart, code: rootCode || !rows.size, root: true }));
  for (const r of rows.values()) jobs.push(() => describe(root, r.name, r.dir, { docs: false, code: true, root: false, url: r.url, branch: r.branch }));
  const repos: LocalRepo[] = [];
  // อ่านพร้อมกันทีละไม่กี่ repo เครื่องจะได้ไม่หน่วง
  for (let i = 0; i < jobs.length; i += 4) repos.push(...await Promise.all(jobs.slice(i, i + 4).map((job) => job())));
  cache.set(root, { at: Date.now(), key, repos });
  return repos;
}
export const forWeb = ({ name, path: p, docs, code, state, web, host, branch }: LocalRepo): SnapshotRepo => ({ name, path: p, docs, code, state, web, host, branch });
