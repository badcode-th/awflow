import "server-only";
import { createHash } from "node:crypto";
import path from "node:path";
import { headings, linksIn, resolveIn } from "@/lib/wiki";
import type { WikiDoc, WikiGraph, WikiHit, WikiIndex, WikiItem } from "@/lib/types";
import type { WikiSync } from "../../packages/connector/src/protocol";
import { scanWiki } from "../../packages/connector/src/wiki";
import { redact } from "../../packages/connector/src/redact";
import { HttpError } from "./http";
import { sql, tx } from "./db";
import { imagePaths } from "./images";

const MAX_FILE = 512 * 1024, MAX_FILES = 2000, MAX_TOTAL = 24 * 1024 * 1024;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const validSha = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{64}$/i.test(value);
const validPath = (value: unknown) => {
  if (typeof value !== "string" || value.length > 500 || !value.startsWith("aidlc/") || !value.endsWith(".md") || value.includes("\0") || value.includes("\\")) return false;
  const parts = value.split("/");
  return parts.every((part) => part && part !== ".." && !part.startsWith("."));
};
const fallbackTitle = (path: string) => path.slice(path.lastIndexOf("/") + 1, -3);
const titleOf = (path: string, text: string) => headings(text).find((heading) => heading.depth === 1)?.text ?? fallbackTitle(path);
const iso = (value: unknown) => {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
};
const escapeLike = (value: string) => value.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");

interface WikiRow { path: string; sha: string; title: string; mtime: Date; updated_at: Date; machine_id: string }
interface WorkMapRow { id: string; space: string; dir: string; label: string }
interface WikiResult { need: string[] }

function workKey(path: string) {
  const parts = path.split("/");
  return parts[0] === "aidlc" && parts[1] === "spaces" && parts[3] === "intents" && parts[2] && parts[4] ? `${parts[2]}/${parts[4]}` : null;
}

/** ฉบับที่แสดงของแต่ละไฟล์ เครื่องที่ถูกตัดแล้วใช้เฉพาะตอนไม่มีเครื่องอื่นส่งเอกสารมา ไม่อย่างนั้นไฟล์ที่ลบไปแล้วจะค้าง */
const SHOWN = `with ranked as (
    select d.*,row_number() over (partition by d.path order by least(d.mtime,now()) desc,d.updated_at desc,d.machine_id desc) as n
    from wiki_docs d left join machines m on m.id=d.machine_id where d.project_id=$1 and d.body is not null
      and (m.revoked_at is null or not exists (select 1 from wiki_manifests w join machines o on o.id=w.machine_id where w.project_id=$1 and o.revoked_at is null))
  ), shown as (select * from ranked where n=1)`;
const visible = (projectId: string) => sql<WikiRow>(`${SHOWN} select path,sha,title,mtime,updated_at,machine_id from shown`, [projectId]);

async function workMap(projectId: string): Promise<Map<string, WorkMapRow>> {
  const rows = await sql<WorkMapRow>("select id,space,dir,data->>'label' as label from works where project_id=$1", [projectId]);
  return new Map(rows.map((row) => [`${row.space}/${row.dir}`, row]));
}

function item(row: WikiRow, works: Map<string, WorkMapRow>): WikiItem {
  const work = workKey(row.path), found = work ? works.get(work) : undefined;
  return { path: row.path, title: row.title, updatedAt: new Date(Math.min(+new Date(row.mtime), +new Date(row.updated_at))).toISOString(), workId: found?.id ?? null, work: found?.label ?? null };
}

type Backlinks = Map<string, WikiDoc["backlinks"]>;
/** ลิงก์ย้อนกลับของแต่ละโปรเจกต์ คิดใหม่เมื่อเนื้อหาเปลี่ยน เก็บเท่าที่ใช้ล่าสุด */
const graphs = new Map<string, { revision: string; links: Backlinks }>();

async function backlinksOf(projectId: string, rows: WikiRow[]): Promise<Backlinks> {
  const revision = sha256(rows.map((row) => `${row.path}\0${row.sha}`).sort().join("\n")), cached = graphs.get(projectId);
  graphs.delete(projectId);
  if (cached?.revision === revision) { graphs.set(projectId, cached); return cached.links; }
  const paths = new Set(rows.map((row) => row.path)), links: Backlinks = new Map();
  for (const row of await sql<{ path: string; title: string; body: string }>(`${SHOWN} select path,title,body from shown order by path`, [projectId])) {
    const lines = row.body.split("\n"), seen = new Set([row.path]);
    for (const link of linksIn(row.body)) {
      const to = resolveIn(link, row.path, paths)?.path;
      if (!to || seen.has(to)) continue;
      seen.add(to);
      const list = links.get(to) ?? [];
      list.push({ path: row.path, title: row.title, text: around(lines[link.line - 1], link.raw) });
      links.set(to, list);
    }
  }
  graphs.set(projectId, { revision, links });
  if (graphs.size > 50) graphs.delete(graphs.keys().next().value!);
  return links;
}
/** บรรทัดยาวตัดเหลือรอบคำที่หา */
function around(line: string, word: string) {
  if (line.length <= 200) return line.trim();
  const at = Math.max(0, line.toLowerCase().indexOf(word.toLowerCase()) - 60);
  return `${at ? "…" : ""}${line.slice(at, at + 200).trim()}…`;
}

export async function syncWiki(projectId: string, machineId: string, wiki: WikiSync): Promise<WikiResult> {
  return tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const hasManifest = Array.isArray((wiki as Partial<WikiSync>).files);
    const files = hasManifest ? (wiki.files ?? []) : [];
    if (hasManifest && files.length > MAX_FILES) throw new HttpError(400, "รายการเอกสารมากเกินไป");
    if (hasManifest && (!Number.isInteger(wiki.skipped) || wiki.skipped < 0)) throw new HttpError(400, "จำนวนเอกสารที่ข้ามไม่ถูกต้อง");
    const manifest = new Map<string, { sha: string; mtime: string }>();
    for (const file of files) {
      const mtime = iso(file?.mtime);
      if (!validPath(file?.path) || !validSha(file?.sha) || !mtime || manifest.has(file.path)) throw new HttpError(400, "รายการเอกสารไม่ถูกต้อง");
      manifest.set(file.path, { sha: file.sha.toLowerCase(), mtime });
    }
    const texts = Array.isArray((wiki as Partial<WikiSync>).texts) ? wiki.texts : [];
    const textPaths = new Set<string>();
    for (const text of texts) {
      if (!validPath(text?.path) || !validSha(text?.sha) || textPaths.has(text?.path) || typeof text?.text !== "string" || text.text.includes("\0") || Buffer.byteLength(text.text, "utf8") > MAX_FILE) {
        throw new HttpError(400, "ข้อความเอกสารไม่ถูกต้อง");
      }
      textPaths.add(text.path);
      if (sha256(text.text) !== text.sha.toLowerCase()) throw new HttpError(400, "เอกสารมี sha ไม่ตรงกัน");
      if (hasManifest && !manifest.has(text.path)) throw new HttpError(400, "เอกสารไม่ได้อยู่ใน manifest");
      if (hasManifest && manifest.get(text.path)!.sha !== text.sha.toLowerCase()) throw new HttpError(400, "เอกสารไม่ตรงกับ manifest");
    }
    if (!hasManifest && texts.length) {
      const own = await q<{ path: string; sha: string }>("select path,sha from wiki_docs where project_id=$1 and machine_id=$2 and path=any($3::text[])", [projectId, machineId, texts.map((text) => text.path)]);
      if (own.length !== texts.length || texts.some((text) => own.find((row) => row.path === text.path)?.sha !== text.sha.toLowerCase())) throw new HttpError(400, "เอกสารไม่ตรงกับ manifest");
    }
    if (hasManifest) {
      const skipped = Number.isInteger(wiki.skipped) && wiki.skipped >= 0 ? wiki.skipped : 0;
      await q(`insert into wiki_manifests (project_id,machine_id,skipped,updated_at) values ($1,$2,$3,now())
        on conflict (project_id,machine_id) do update set skipped=$3,updated_at=now()`, [projectId, machineId, skipped]);
      const rows = [...manifest];
      await q(`insert into wiki_docs (project_id,machine_id,path,sha,title,body,mtime)
          select $1,$2,x.path,x.sha,x.title,null,x.mtime from unnest($3::text[],$4::text[],$5::text[],$6::timestamptz[]) as x(path,sha,title,mtime)
        on conflict (project_id,machine_id,path) do update set sha=excluded.sha,mtime=excluded.mtime,updated_at=now(),
          title=case when wiki_docs.sha<>excluded.sha then excluded.title else wiki_docs.title end,
          body=case when wiki_docs.sha<>excluded.sha then null else wiki_docs.body end
        where wiki_docs.sha<>excluded.sha or wiki_docs.mtime<>excluded.mtime`,
        [projectId, machineId, rows.map(([p]) => p), rows.map(([, f]) => f.sha), rows.map(([p]) => fallbackTitle(p)), rows.map(([, f]) => f.mtime)]);
      await q("delete from wiki_docs where project_id=$1 and machine_id=$2 and not (path=any($3::text[]))", [projectId, machineId, [...manifest.keys()]]);
    }
    for (const text of texts) {
      const body = redact(text.text);
      await q("update wiki_docs set title=$4,body=$5,updated_at=now() where project_id=$1 and machine_id=$2 and path=$3 and body is distinct from $5", [projectId, machineId, text.path, titleOf(text.path, body), body]);
    }
    if (texts.length) {
      const [{ size }] = await q<{ size: string }>("select coalesce(sum(octet_length(body)),0)::text as size from wiki_docs where project_id=$1 and machine_id=$2", [projectId, machineId]);
      if (Number(size) > MAX_TOTAL) throw new HttpError(400, "เอกสารรวมใหญ่เกินไป");
    }
    const need = await q<{ path: string }>("select path from wiki_docs where project_id=$1 and machine_id=$2 and body is null order by path", [projectId, machineId]);
    return { need: need.map((row) => row.path) };
  });
}

/** เอกสารของโปรเจกต์ตัวอย่าง โปรเจกต์ที่สร้างก่อนมีหน้านี้จะได้ตอนเปิดครั้งแรก */
export const DEMO_ROOT = path.join(process.cwd(), "packages", "reader", "demo", "workspace");
export async function loadDemoWiki(projectId: string) { await syncWiki(projectId, "demo-workspace", await scanWiki(DEMO_ROOT)); }

export async function wikiIndex(projectId: string): Promise<WikiIndex> {
  if ((await sql("select 1 from projects where id=$1 and demo and not exists (select 1 from wiki_manifests where project_id=$1)", [projectId])).length) await loadDemoWiki(projectId);
  const [rows, works, skipped, images] = await Promise.all([
    visible(projectId), workMap(projectId), sql<{ skipped: number }>("select coalesce(max(skipped),0)::int as skipped from wiki_manifests where project_id=$1", [projectId]), imagePaths(projectId),
  ]);
  return { docs: rows.map((row) => item(row, works)).toSorted((a, b) => a.path.localeCompare(b.path)), skipped: skipped[0]?.skipped ?? 0, images: images.map((row) => row.path) };
}

/** เส้นระหว่างเอกสาร คู่เดียวกันนับครั้งเดียว */
export async function wikiGraph(projectId: string): Promise<WikiGraph> {
  const seen = new Set<string>(), links: WikiGraph["links"] = [];
  for (const [to, from] of await backlinksOf(projectId, await visible(projectId))) for (const b of from) {
    const key = [b.path, to].sort().join("\0");
    if (!seen.has(key)) { seen.add(key); links.push([b.path, to]); }
  }
  return { links };
}

export async function wikiDoc(projectId: string, path: string): Promise<WikiDoc> {
  const [rows, works] = await Promise.all([visible(projectId), workMap(projectId)]), row = rows.find((doc) => doc.path === path);
  if (!row) throw new HttpError(404, "ไม่พบเอกสารนี้");
  const [links, [doc], [machine]] = await Promise.all([
    backlinksOf(projectId, rows),
    sql<{ body: string | null }>("select body from wiki_docs where project_id=$1 and machine_id=$2 and path=$3", [projectId, row.machine_id, path]),
    sql<{ name: string }>("select name from machines where id=$1", [row.machine_id]),
  ]);
  if (!doc?.body && doc?.body !== "") throw new HttpError(404, "ไม่พบเอกสารนี้");
  return { ...item(row, works), text: doc.body, machine: machine?.name ?? null, backlinks: links.get(path) ?? [] };
}

export async function wikiSearch(projectId: string, query: string): Promise<WikiHit[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 100) throw new HttpError(400, "คำค้นต้องยาว 2 ถึง 100 ตัวอักษร");
  const words = q.toLocaleLowerCase().split(/\s+/).filter(Boolean), conditions: string[] = [], params: unknown[] = [projectId];
  for (const word of words) {
    params.push(`%${escapeLike(word)}%`);
    conditions.push(`lower(coalesce(title,'') || ' ' || path || ' ' || coalesce(body,'')) like $${params.length} escape '\\'`);
  }
  const rows = await sql<{ path: string; title: string; body: string }>(`${SHOWN} select path,title,body from shown where ${conditions.join(" and ")}
    order by case when lower(title) like $${params.length + 1} escape '\\' then 0 else 1 end,path limit 50`, [...params, `%${escapeLike(q.toLocaleLowerCase())}%`]);
  return rows.map((row) => {
    const lowerTitle = row.title.toLocaleLowerCase();
    const lines = row.body.split(/\r?\n/).map((text, i) => ({ text, at: i + 1 })).filter((line) => words.some((word) => line.text.toLocaleLowerCase().includes(word))).slice(0, 3).map(({ text, at }) => ({ text: around(text, words.find((word) => text.toLocaleLowerCase().includes(word))!), at }));
    return { path: row.path, title: row.title, inTitle: words.every((word) => lowerTitle.includes(word)), lines };
  });
}
