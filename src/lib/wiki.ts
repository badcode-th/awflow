/** ลิงก์และหัวข้อของเอกสาร ใช้ทั้งในเว็บและเซิร์ฟเวอร์ เอกสารมาจากเครื่องอื่น ทุกอย่างที่นี่จึงต้องใช้เวลาตามความยาวเท่านั้น */
export interface WikiHeading { depth: number; text: string; id: string; /** บรรทัดที่ เริ่มจาก 1 */ line: number }
export interface WikiLink { raw: string; kind: "md" | "wiki" | "code"; target: string; label: string; line: number }
export interface WikiTarget { path: string; hash: string | null }

/** บรรทัดที่ไม่ได้อยู่ในบล็อกโค้ด */
function* prose(text: string): Generator<[line: string, at: number]> {
  let open: { char: string; length: number } | null = null, at = 0;
  for (const raw of text.split("\n")) {
    at++;
    const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw, body = line.trimStart(), char = body[0];
    if (char === "`" || char === "~") {
      let length = 1;
      while (body[length] === char) length++;
      if (length >= 3) {
        if (!open) { if (char === "~" || !body.includes("`", length)) { open = { char, length }; continue; } }
        else if (open.char === char && length >= open.length && !body.slice(length).trim()) { open = null; continue; }
      }
    }
    if (!open) yield [line, at];
  }
}

/** แบบเดียวกับ GitHub และเก็บสระกับวรรณยุกต์ไทยไว้ */
const slug = (text: string) => text.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}\p{M}\p{Pc}\- ]/gu, "").replaceAll(" ", "-");
const plain = (text: string) => text.replace(/\[([^\][]*)\]\([^()]*\)/g, "$1").replace(/`|\*\*|__/g, "").trim();

export function headings(text: string): WikiHeading[] {
  const out: WikiHeading[] = [], used = new Set<string>(), next = new Map<string, number>();
  for (const [line, at] of prose(text)) {
    const body = line.trimStart();
    let depth = 0;
    while (body[depth] === "#") depth++;
    if (!depth || depth > 6 || line.length - body.length > 3 || !/[ \t]/.test(body[depth] ?? "")) continue;
    let name = body.slice(depth).trim(), end = name.length;
    while (name[end - 1] === "#") end--;
    if (end < name.length && (!end || /[ \t]/.test(name[end - 1]))) name = name.slice(0, end);
    name = plain(name.slice(0, 1000));
    if (!name) continue;
    const base = slug(name) || "section";
    let id = base, n = next.get(base) ?? 0;
    while (used.has(id)) id = `${base}-${++n}`;
    next.set(base, n); used.add(id);
    out.push({ depth, text: name, id, line: at });
  }
  return out;
}

const external = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const decode = (value: string) => { try { return decodeURIComponent(value); } catch { return null; } };
const folder = (path: string) => path.slice(0, path.lastIndexOf("/"));
const intent = (path: string) => /(?:^|\/)intents\/([^/]+)/.exec(path)?.[1] ?? "";
const withMd = (path: string) => (path.toLowerCase().endsWith(".md") ? path : `${path}.md`);

function normal(value: string, from: string): string | null {
  if (!value || /[\0\\]/.test(value) || external.test(value)) return null;
  const parts: string[] = [];
  for (const part of (value.startsWith("/") || value.startsWith("aidlc/") ? value : `${folder(from)}/${value}`).split("/")) {
    if (!part || part === ".") continue;
    if (part !== "..") parts.push(part);
    else { parts.pop(); if (!parts.length) return null; }
  }
  return parts[0] === "aidlc" ? withMd(parts.join("/")) : null;
}

interface Lookup { all: Set<string>; names: Map<string, string[]> }
const lookups = new WeakMap<object, Lookup>();
function lookup(paths: Set<string> | string[]): Lookup {
  let l = lookups.get(paths);
  if (!l) {
    l = { all: new Set(paths), names: new Map() };
    for (const p of l.all) { const name = p.slice(p.lastIndexOf("/") + 1).toLowerCase(), same = l.names.get(name); if (same) same.push(p); else l.names.set(name, [p]); }
    lookups.set(paths, l);
  }
  return l;
}

/** ชื่อซ้ำกันได้ทุกงาน จึงเลือกที่ใกล้เอกสารต้นทางที่สุด */
function nearest(name: string, from: string, { names }: Lookup): string | null {
  const want = withMd(name.replace(/^(?:\.{0,2}\/)+/, "")).toLowerCase();
  const rank = (p: string) => (folder(p) === folder(from) ? 0 : intent(p) === intent(from) ? 1 : 2);
  let best: string | null = null;
  for (const p of names.get(want.slice(want.lastIndexOf("/") + 1)) ?? []) {
    if (want.includes("/") && !p.toLowerCase().endsWith(`/${want}`)) continue;
    const order = best === null ? -1 : rank(p) - rank(best) || p.split("/").length - best.split("/").length || (p < best ? -1 : 1);
    if (order < 0) best = p;
  }
  return best;
}

/** ลิงก์ markdown หรือ [[ลิงก์แบบ wiki]] ไปหน้าไหน null คือไม่มีหน้านั้นหรือเป็นเว็บข้างนอก */
export function resolveLink(target: string, from: string, paths: Set<string> | string[]): WikiTarget | null {
  const l = lookup(paths), value = target.trim(), wiki = value.startsWith("[[") && value.endsWith("]]");
  const inner = wiki ? value.slice(2, -2).split("|", 1)[0].trim() : value, at = inner.indexOf("#");
  const name = (at < 0 ? inner : inner.slice(0, at)).trim(), hash = at < 0 ? null : inner.slice(at + 1);
  if (wiki) {
    const to = hash === null ? null : slug(hash.trim());
    if (!name) return hash === null ? null : { path: from, hash: to };
    if (external.test(name)) return null;
    const path = [normal(name, from), normal(`aidlc/${name}`, from)].find((p) => p && l.all.has(p)) ?? nearest(name, from, l);
    return path ? { path, hash: to } : null;
  }
  const to = hash === null ? null : decode(hash), file = decode(name);
  if (file === null || (hash !== null && to === null)) return null;
  const path = file ? normal(file, from) : hash === null ? null : from;
  return path && l.all.has(path) ? { path, hash: to } : null;
}
export const isDocName = (code: string) => code.length <= 500 && /^[^\s`]+\.md$/i.test(code);
/** ชื่อไฟล์ในโค้ดแทรก เอกสารของ AI-DLC อ้างถึงกันแบบนี้ */
export const resolveCode = (code: string, from: string, paths: Set<string> | string[]) => resolveLink(code, from, paths) ?? resolveLink(`[[${code}]]`, from, paths);
export const resolveIn = (k: WikiLink, from: string, paths: Set<string> | string[]) => (k.kind === "md" ? resolveLink(k.target, from, paths) : k.kind === "wiki" ? resolveLink(`[[${k.target}]]`, from, paths) : resolveCode(k.target, from, paths));

/** หาตัวถัดไปโดยจำผลเดิม เรียกด้วยตำแหน่งที่ไม่ถอยหลังเท่านั้น รวมแล้วจึงอ่านบรรทัดรอบเดียว */
function finder(line: string, needle: string) {
  let at = -2;
  return (from: number) => { if (at === -2 || (at >= 0 && at < from)) at = line.indexOf(needle, from); return at; };
}
export function linksIn(text: string): WikiLink[] {
  const out: WikiLink[] = [];
  for (const [line, no] of prose(text)) {
    if (!line.includes("[") && !line.includes("`")) continue;
    const tick = finder(line, "`"), close = finder(line, "]"), end = finder(line, ")"), both = finder(line, "]]");
    for (let i = 0; i < line.length;) {
      if (line[i] === "`") {
        let run = 1;
        while (line[i + run] === "`") run++;
        const j = run === 1 ? tick(i + 1) : -1;
        if (j < 0) { i += run; continue; }
        const code = line.slice(i + 1, j).trim();
        if (isDocName(code)) out.push({ raw: line.slice(i, j + 1), kind: "code", target: code, label: code, line: no });
        i = j + 1; continue;
      }
      if (line[i] !== "[") { i++; continue; }
      if (line[i + 1] === "[") {
        const j = both(i + 2);
        if (j >= 0) {
          const inner = line.slice(i + 2, j), bar = inner.indexOf("|"), target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
          if (target) out.push({ raw: line.slice(i, j + 2), kind: "wiki", target, label: (bar < 0 ? target : inner.slice(bar + 1)).trim() || target, line: no });
          i = j + 2; continue;
        }
      }
      const j = close(i + 1);
      if (j < 0) { i++; continue; }
      const k = line[j + 1] === "(" ? end(j + 2) : -1;
      if (k < 0) { i++; continue; }
      let target = line.slice(j + 2, k).trim();
      if (target.startsWith("<")) target = target.slice(1).split(">", 1)[0];
      else target = target.split(/[ \t]/, 1)[0];
      if (target && line[i - 1] !== "!") out.push({ raw: line.slice(i, k + 1), kind: "md", target, label: line.slice(i + 1, j), line: no });
      i = k + 1;
    }
  }
  return out;
}
