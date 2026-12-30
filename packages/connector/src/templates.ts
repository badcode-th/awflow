import { constants, existsSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync, closeSync } from "node:fs";
import path from "node:path";
import { say } from "./say";

export interface StoredPairing { url: string; token: string; name: string; /** ตัวเลือกของ start ที่ใช้ตอนทำงานเบื้องหลัง */ args?: string[]; /** เจ้าของเครื่องยอมให้เปิดงานแก้ bug เองในโฟลเดอร์นี้ */ autofix?: boolean }
export interface DownloadedTemplate { name: string; body: string }

const NAME = /^[a-z0-9][a-z0-9-]{0,79}$/;

export function validTemplateName(name: unknown): name is string {
  return typeof name === "string" && NAME.test(name) && !/(?:-questions|-timestamp)$/.test(name);
}

function realpathWithMissing(file: string): string {
  const absolute = path.resolve(file), missing: string[] = [];
  let current = absolute;
  while (!existsSync(current)) {
    missing.unshift(path.basename(current));
    current = path.dirname(current);
  }
  return path.join(realpathSync(current), ...missing);
}

function inside(file: string, directory: string) {
  const relative = path.relative(directory, file);
  return relative === "" || (relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function rejectSymlinkPath(file: string) {
  const absolute = path.resolve(file), parsed = path.parse(absolute);
  let current = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error(say(`ไม่เขียนผ่าน symlink: ${file}`, `Refusing to write through a symlink: ${file}`));
  }
}

export function makeDirectory(file: string) {
  const absolute = path.resolve(file), parsed = path.parse(absolute);
  let current = parsed.root;
  for (const part of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (existsSync(current)) {
      if (lstatSync(current).isSymbolicLink()) throw new Error(say(`ไม่เขียนผ่าน symlink: ${current}`, `Refusing to write through a symlink: ${current}`));
      if (!lstatSync(current).isDirectory()) throw new Error(say(`ปลายทางไม่ใช่โฟลเดอร์: ${current}`, `The target is not a directory: ${current}`));
    } else mkdirSync(current);
  }
}

function writeNoSymlink(file: string, body: string, replace: boolean) {
  const flags = constants.O_WRONLY | constants.O_NOFOLLOW | (replace ? constants.O_TRUNC : constants.O_CREAT | constants.O_EXCL);
  const fd = openSync(file, flags, 0o600);
  try { writeFileSync(fd, body, "utf8"); } finally { closeSync(fd); }
}

async function download(url: string, token: string): Promise<DownloadedTemplate[]> {
  const response = await fetch(`${url.replace(/\/$/, "")}/api/connector/templates`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  const data = await response.json().catch(() => ({})) as { templates?: unknown; error?: string };
  if (!response.ok) throw new Error(data.error ?? say(`เว็บตอบ ${response.status}`, `The server answered ${response.status}`));
  if (!Array.isArray(data.templates)) throw new Error(say("ข้อมูลแม่แบบจากเว็บไม่ถูกต้อง", "The server returned invalid templates"));
  return data.templates.map((item) => {
    if (!item || typeof item !== "object" || !validTemplateName((item as { name?: unknown }).name) || typeof (item as { body?: unknown }).body !== "string") throw new Error(say("ข้อมูลแม่แบบจากเว็บไม่ถูกต้อง", "The server returned invalid templates"));
    return { name: (item as { name: string }).name, body: (item as { body: string }).body };
  });
}

export async function runTemplates(root: string, pairing: StoredPairing, out: string | undefined, replace: boolean) {
  const project = realpathSync(path.resolve(root));
  const target = path.resolve(project, out ?? "awflow-templates");
  const realTarget = realpathWithMissing(target);
  const aidlc = realpathWithMissing(path.join(project, "aidlc"));
  if (inside(realTarget, aidlc)) throw new Error(say("ปลายทางอยู่ใน aidlc/ ไม่ได้", "The target cannot be inside aidlc/"));
  rejectSymlinkPath(target);
  const templates = await download(pairing.url, pairing.token);
  if (!templates.length) { console.log(say("ยังไม่มีแม่แบบเอกสารบนเว็บ", "No document templates on the web yet")); return { written: [], unchanged: [], skipped: [] }; }
  makeDirectory(target);
  const written: string[] = [], unchanged: string[] = [], skipped: string[] = [];
  for (const template of templates) {
    const file = path.join(target, `${template.name}.md`);
    if (existsSync(file)) {
      const stat = lstatSync(file);
      if (stat.isSymbolicLink()) { skipped.push(`${template.name}.md (${say("เป็น symlink", "symlink")})`); continue; }
      if (!stat.isFile()) { skipped.push(`${template.name}.md (${say("ไม่ใช่ไฟล์", "not a file")})`); continue; }
      if (readFileSync(file, "utf8") === template.body) { unchanged.push(`${template.name}.md`); continue; }
      if (!replace) { skipped.push(`${template.name}.md (${say("มีไฟล์ต่างกัน ใช้ --replace", "different file, use --replace")})`); continue; }
      try { writeNoSymlink(file, template.body, true); written.push(`${template.name}.md`); } catch { skipped.push(`${template.name}.md (${say("เขียนไม่ได้", "could not write")})`); }
    } else {
      try { writeNoSymlink(file, template.body, false); written.push(`${template.name}.md`); } catch { skipped.push(`${template.name}.md (${say("เขียนไม่ได้", "could not write")})`); }
    }
  }
  if (written.length) console.log(say(`เขียนไฟล์แล้ว: ${written.join(", ")}`, `Written: ${written.join(", ")}`));
  if (unchanged.length) console.log(say(`เหมือนเดิม: ${unchanged.join(", ")}`, `Unchanged: ${unchanged.join(", ")}`));
  if (skipped.length) console.log(say(`ข้าม: ${skipped.join(", ")}`, `Skipped: ${skipped.join(", ")}`));
  const displayTarget = out ?? "awflow-templates";
  console.log(say(`คัดลอกไป AI-DLC ด้วย: cp -n ${displayTarget}/*.md aidlc/spaces/default/memory/templates/`, `Copy them into AI-DLC with: cp -n ${displayTarget}/*.md aidlc/spaces/default/memory/templates/`));
  return { written, unchanged, skipped };
}
