"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { BigButton, Empty, Head, Load, PageHead } from "@/components/bits";
import { WikiGraph } from "@/components/wiki-graph";
import { WikiText } from "@/components/wiki-text";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/api";
import { fileUrl } from "@/lib/files";
import { fmtAt } from "@/lib/format";
import { t } from "@/lib/i18n";
import { stageName } from "@/lib/stages";
import type { ProjectItem, WikiDoc, WikiHit, WikiIndex, WikiItem } from "@/lib/types";
import { headings } from "@/lib/wiki";

const href = (project: string, path: string, hash?: string | null) => `/docs/${project}?${new URLSearchParams({ path })}${hash ? `#${encodeURIComponent(hash)}` : ""}`;

export function Wiki({ project }: { project: string }) {
  const search = useSearchParams(), path = search.get("path"), graph = !path && search.get("view") === "graph";
  const index = useQuery({ queryKey: ["wiki", project], queryFn: () => api<WikiIndex>(`/projects/${project}/wiki`), refetchInterval: 15_000 });
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const [menu, setMenu] = useState(false);
  const name = projects.data?.find((p) => p.id === project)?.name ?? "";
  return (
    <>
      <PageHead back={{ href: `/projects/${project}`, label: name || t("โปรเจกต์", "Projects") }} title={t("เอกสาร", "Documents")} action={<BigButton variant="outline" className="lg:hidden" onClick={() => setMenu(true)}>{t("ไฟล์ทั้งหมด", "All files")}</BigButton>} />
      <Load q={index}>{(ix) => !ix.docs.length ? <Empty title={t("ยังไม่มีเอกสาร", "No documents yet")}>{t("เอกสารจะขึ้นเมื่อเปิดตัวเชื่อมในโฟลเดอร์ที่มี aidlc ถ้าเปิดค้างไว้ก่อนอัปเดตเว็บ ให้ดาวน์โหลดตัวเชื่อมใหม่แล้วเปิดอีกครั้ง", "Documents appear when the connector runs in a folder that has aidlc. If it was already running before awflow was updated, download the connector again and restart it")}</Empty> : <>
        <div className="grid items-start gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] overflow-y-auto p-1 lg:block"><Files project={project} index={ix} path={path} /></div>
          {path ? <Page project={project} path={path} docs={ix.docs} images={ix.images} /> : graph ? <WikiGraph project={project} docs={ix.docs} /> : <Recent project={project} docs={ix.docs} />}
        </div>
        <Sheet open={menu} onOpenChange={setMenu}><SheetContent side="left" initialFocus={false} className="w-[min(22rem,90vw)]! overflow-y-auto"><SheetHeader><SheetTitle className="text-xl">{t("ไฟล์ทั้งหมด", "All files")}</SheetTitle></SheetHeader><div className="px-4 pb-8"><Files project={project} index={ix} path={path} onOpen={() => setMenu(false)} /></div></SheetContent></Sheet>
      </>}</Load>
    </>
  );
}

function Recent({ project, docs }: { project: string; docs: WikiItem[] }) {
  const newest = docs.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 12);
  return (
    <section><Head title={t("แก้ล่าสุด", "Recently changed")} action={docs.length > 1 && <Link href={`/docs/${project}?view=graph`} className="flex min-h-11 items-center underline underline-offset-3">{t("ดูเป็นกราฟ", "Show as a graph")}</Link>} />
      <ul>{newest.map((d) => <li key={d.path} className="relative border-b py-2.5 hover:bg-muted"><Link href={href(project, d.path)} className="font-medium wrap-anywhere after:absolute after:inset-0">{d.title}</Link><p className="text-[15px] text-muted-foreground">{[d.work, fmtAt(d.updatedAt)].filter(Boolean).join(", ")}</p></li>)}</ul></section>
  );
}

function Files({ project, index, path, onOpen }: { project: string; index: WikiIndex; path: string | null; onOpen?: () => void }) {
  const [find, setFind] = useState(""), q = useDeferredValue(find.trim());
  const hits = useQuery({ queryKey: ["wiki-search", project, q], enabled: q.length > 1, refetchInterval: false, placeholderData: keepPreviousData, queryFn: () => api<WikiHit[]>(`/projects/${project}/wiki/search?${new URLSearchParams({ q })}`) });
  return (
    <>
      <Input value={find} onChange={(e) => setFind(e.target.value)} maxLength={100} placeholder={t("ค้นหาในเอกสาร", "Search documents")} aria-label={t("ค้นหาในเอกสาร", "Search documents")} className="mb-3 h-11 text-base md:h-10" />
      {q.length > 1 ? <Load q={hits}>{(xs) => !xs.length ? <p className="text-muted-foreground">{t("ไม่พบคำนี้", "Nothing found")}</p> : (
        <ul aria-label={t("ผลการค้นหา", "Search results")}>{xs.map((h) => <li key={h.path} className="relative border-b py-2 hover:bg-muted"><Link href={href(project, h.path)} onClick={onOpen} className="font-medium wrap-anywhere after:absolute after:inset-0">{h.title}</Link><p className="text-sm wrap-anywhere text-muted-foreground">{where(h.path, index.docs.find((d) => d.path === h.path)?.work)}</p>
          {h.lines.map((l) => <p key={l.at} className="line-clamp-2 text-sm wrap-anywhere text-muted-foreground"><Mark text={l.text} q={q} /></p>)}</li>)}</ul>)}</Load>
        : <nav aria-label={t("ไฟล์", "Files")}><Folder node={tree(index.docs)} project={project} path={path} onOpen={onOpen} /></nav>}
      {index.skipped > 0 && <p className="mt-3 text-sm text-muted-foreground">{t(`มี ${index.skipped} ไฟล์ที่ใหญ่เกินไป จึงไม่ได้แสดง`, `${index.skipped} files are too large to show`)}</p>}
    </>
  );
}
function Mark({ text, q }: { text: string; q: string }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), low = text.toLowerCase(), out: React.ReactNode[] = [];
  // ตัวพิมพ์เล็กบางภาษายาวไม่เท่าเดิม ตำแหน่งจะเพี้ยน จึงไม่เน้นคำ
  if (low.length !== text.length) return text;
  for (let i = 0; i < text.length;) {
    const next = words.map((w) => [low.indexOf(w, i), w.length] as const).filter(([at]) => at >= 0).sort((a, b) => a[0] - b[0])[0];
    if (!next) { out.push(text.slice(i)); break; }
    out.push(text.slice(i, next[0]), <mark key={next[0]} className="bg-info-bg text-foreground">{text.slice(next[0], next[0] + next[1])}</mark>); i = next[0] + next[1];
  }
  return out;
}

interface Node { name: string; key: string; label: string; dirs: Node[]; files: WikiItem[] }
/** ตัดชั้นที่มีลูกชั้นเดียวออก (aidlc/spaces/default/intents) เหลือเฉพาะชั้นที่ช่วยหา */
function tree(docs: WikiItem[]): Node {
  const root: Node = { name: "", key: "", label: "", dirs: [], files: [] };
  for (const d of docs) {
    const parts = d.path.split("/"); let at = root;
    for (const [i, name] of parts.slice(0, -1).entries()) {
      let next = at.dirs.find((x) => x.name === name);
      if (!next) at.dirs.push(next = { name, key: `${at.key}/${name}`, label: parts[i - 1] === "intents" ? d.work ?? name : stageName(name, name), dirs: [], files: [] });
      at = next;
    }
    at.files.push(d);
  }
  const flat = (n: Node): Node => ({ ...n, dirs: n.dirs.map(flat).flatMap((x) => (!x.files.length && ["aidlc", "spaces", "intents"].includes(x.name) ? x.dirs : !x.files.length && x.dirs.length === 1 ? [{ ...x.dirs[0], label: `${x.label} / ${x.dirs[0].label}` }] : [x])) });
  const out = flat(root);
  return out.dirs.length === 1 && !out.files.length ? out.dirs[0] : out;
}
function Folder({ node, project, path, onOpen }: { node: Node; project: string; path: string | null; onOpen?: () => void }) {
  return (
    <ul className="[&_ul]:ml-2.5 [&_ul]:border-l [&_ul]:pl-2">
      {node.dirs.map((d) => <Dir key={d.key} node={d} project={project} path={path} onOpen={onOpen} />)}
      {node.files.map((f) => <li key={f.path}><Link href={href(project, f.path)} onClick={onOpen} aria-current={f.path === path ? "page" : undefined} title={f.title} className={cn("flex min-h-11 items-center rounded-md px-2 py-1 text-[15px] leading-snug wrap-anywhere hover:bg-muted lg:min-h-8", f.path === path && "bg-secondary! font-medium")}>{f.path.split("/").at(-1)!.replace(/\.md$/, "")}</Link></li>)}
    </ul>
  );
}
function Dir({ node, project, path, onOpen }: { node: Node; project: string; path: string | null; onOpen?: () => void }) {
  const inside = !!path && `/${path}`.startsWith(`${node.key}/`);
  const [open, setOpen] = useState(inside), [was, setWas] = useState(inside);
  if (inside !== was) { setWas(inside); if (inside) setOpen(true); }
  return (
    <li><button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center gap-1 rounded-md px-1 py-1 text-left text-[15px] leading-snug wrap-anywhere hover:bg-muted lg:min-h-8"><ChevronRight aria-hidden className={cn("size-4 shrink-0 text-muted-foreground", open && "rotate-90")} />{node.label}</button>
      {open && <Folder node={node} project={project} path={path} onOpen={onOpen} />}</li>
  );
}

function Page({ project, path, docs, images }: { project: string; path: string; docs: WikiItem[]; images: string[] }) {
  const q = useQuery({ queryKey: ["wiki-doc", project, path], queryFn: () => api<WikiDoc>(`/projects/${project}/wiki/doc?${new URLSearchParams({ path })}`), refetchInterval: 15_000 });
  return <Load q={q}>{(d) => <Article key={d.path} project={project} d={d} docs={docs} images={images} />}</Load>;
}
/** เนื้อหาโหลดทีหลัง เบราว์เซอร์จึงเลื่อนไปหัวข้อเองไม่ได้ */
export function useHeadingLink() {
  useEffect(() => {
    const go = () => { const id = safeDecode(location.hash.slice(1)); if (id) document.getElementById(`h-${id}`)?.scrollIntoView(); else window.scrollTo(0, 0); };
    go(); window.addEventListener("hashchange", go); return () => window.removeEventListener("hashchange", go);
  }, []);
}
function Article({ project, d, docs, images }: { project: string; d: WikiDoc; docs: WikiItem[]; images: string[] }) {
  const paths = useMemo(() => docs.map((x) => x.path), [docs]), heads = useMemo(() => headings(d.text).filter((h) => h.depth < 4), [d.text]);
  useHeadingLink();
  return (
    <div className="grid items-start gap-8 xl:grid-cols-[minmax(0,1fr)_200px]">
      <article className="min-w-0">
        <p className="mb-4 text-[15px] wrap-anywhere text-muted-foreground">{where(d.path, d.work)}<br />{t("แก้ล่าสุด", "Changed")} {fmtAt(d.updatedAt)}{d.machine && t(` จากเครื่อง ${d.machine}`, ` on ${d.machine}`)}{d.workId && <> <Link href={`/works/${d.workId}`} className="ml-3 underline underline-offset-3">{t("ดูงานนี้", "See this work")}</Link></>}</p>
        {heads.length > 2 && <details className="mb-5 border-y xl:hidden"><summary className="min-h-11 cursor-pointer py-2.5">{t("หัวข้อในหน้านี้", "On this page")}</summary><Outline heads={heads} /></details>}
        <WikiText text={d.text} from={d.path} paths={paths} images={images} imageUrl={(p) => fileUrl(project, p)} link={(p, hash) => href(project, p, hash)} />
        <section className="mt-10 border-t pt-4"><h2 className="font-semibold">{t("หน้าที่ลิงก์มาหน้านี้", "Pages that link here")}</h2>
          {!d.backlinks.length && <p className="text-muted-foreground">{t("ยังไม่มี", "None")}</p>}
          <ul>{d.backlinks.map((b, i) => <li key={i} className="relative border-b py-2.5 hover:bg-muted"><Link href={href(project, b.path)} className="font-medium wrap-anywhere after:absolute after:inset-0">{b.title}</Link><p className="text-[15px] wrap-anywhere text-muted-foreground">{b.text}</p></li>)}</ul></section>
      </article>
      {heads.length > 2 && <aside className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] overflow-y-auto xl:block"><h2 className="mb-1 text-[15px] text-muted-foreground">{t("หัวข้อในหน้านี้", "On this page")}</h2><Outline heads={heads} /></aside>}
    </div>
  );
}
/** ที่อยู่แบบอ่านง่าย ชื่องานแทนชื่อโฟลเดอร์ */
const where = (path: string, work?: string | null) => path.split("/").map((x, i, all) => (all[i - 1] === "intents" ? work ?? x : i === all.length - 1 ? x : stageName(x, x))).filter((_, i) => !["aidlc", "spaces", "default", "intents"].includes(path.split("/")[i])).join(" / ");
const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
export const Outline = ({ heads }: { heads: ReturnType<typeof headings> }) => (
  <ul className="pb-3">{heads.map((h) => <li key={h.id} style={{ paddingLeft: `${(h.depth - 1) * 0.75}rem` }}><a href={`#${encodeURIComponent(h.id)}`} className="block py-1 text-[15px] leading-snug wrap-anywhere hover:underline max-xl:py-2.5">{h.text}</a></li>)}</ul>
);
