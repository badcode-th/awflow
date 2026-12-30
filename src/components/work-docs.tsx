"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { Empty, Load } from "@/components/bits";
import { choices } from "@/components/markdown";
import { Outline, useHeadingLink } from "@/components/wiki";
import { WikiText } from "@/components/wiki-text";
import { api } from "@/lib/api";
import { fileUrl } from "@/lib/files";
import { stageName } from "@/lib/stages";
import type { WikiIndex, WorkDetail } from "@/lib/types";
import { headings } from "@/lib/wiki";
import { docHref, nameDocs, type NamedDoc } from "@/lib/work-docs";
import { t } from "@/lib/i18n";

/** เอกสารของงาน ชื่อและรูปมาจากคลังเอกสารของโปรเจกต์ ถ้าโหลดคลังไม่ได้ยังอ่านได้โดยใช้ชื่อไฟล์ */
export function useWorkDocs(w: WorkDetail) {
  const index = useQuery({ queryKey: ["wiki", w.projectId], queryFn: () => api<WikiIndex>(`/projects/${w.projectId}/wiki`) });
  const docs = useMemo(() => nameDocs(w.docs, new Map(index.data?.docs.map((d) => [d.path, d.title])), w.label), [w.docs, w.label, index.data]);
  return { docs, index: index.data, ready: !index.isPending };
}

const Name = ({ d }: { d: NamedDoc }) => <>{d.title}{d.unit && <span className="font-normal text-muted-foreground"> {d.unit}</span>}</>;

export function DocList({ work, docs, current }: { work: string; docs: NamedDoc[]; current?: string }) {
  const groups = [...new Set(docs.map((d) => d.stage))];
  return groups.map((g) => <div key={g ?? ""} className="py-2"><h3 className="text-[15px] text-muted-foreground">{g ? stageName(g) : t("เอกสารอื่น", "Other documents")}</h3>
    <ul>{docs.filter((d) => d.stage === g).map((d) => <li key={d.path}><Link href={docHref(work, d.path)} title={d.name} aria-current={d.path === current ? "page" : undefined} className={cn("-mx-2 flex min-h-11 items-center rounded-md px-2 py-1 leading-snug hover:bg-muted lg:min-h-9", d.path === current && "bg-secondary! font-medium")}><span className={cn("wrap-anywhere", !current && "underline decoration-zinc-300 underline-offset-4")}><Name d={d} /></span></Link></li>)}</ul></div>);
}

/** อ่านเอกสารในหน้างาน รายการอยู่ข้าง ๆ จึงสลับอ่านได้โดยไม่ต้องย้อนกลับ */
export function WorkDoc({ w, path }: { w: WorkDetail; path: string }) {
  const { docs, index } = useWorkDocs(w), at = docs.findIndex((d) => d.path === path), doc = docs[at];
  const all = <Link href={`/works/${w.id}`} className="inline-flex min-h-11 items-center underline underline-offset-3">{t("เอกสารทั้งหมดของงานนี้", "All documents of this work")}</Link>;
  if (!doc) return <div><Empty title={t("ไม่พบเอกสารนี้ในงาน", "This document is not in this work")} />{all}</div>;
  const before = docs[at - 1], after = docs[at + 1];
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
      <nav aria-label={t("เอกสารของงาน", "Documents of this work")} className="sticky top-4 hidden max-h-[calc(100dvh-2rem)] overflow-y-auto px-2 lg:block"><DocList work={w.id} docs={docs} current={path} /></nav>
      <article className="max-w-3xl min-w-0">
        {all}
        <Text key={path} w={w} doc={doc} index={index} />
        <nav aria-label={t("เอกสารก่อนและถัดไป", "Previous and next document")} className="mt-10 grid gap-x-6 border-t pt-2 sm:grid-cols-2">
          {before ? <Step work={w.id} d={before} label={t("ก่อนหน้า", "Previous")} /> : <span />}{after && <Step work={w.id} d={after} label={t("ถัดไป", "Next")} end />}</nav>
      </article>
    </div>
  );
}
const Step = ({ work, d, label, end }: { work: string; d: NamedDoc; label: string; end?: boolean }) => <Link href={docHref(work, d.path)} className={cn("block py-2 hover:underline", end && "sm:text-right")}><span className="block text-[15px] text-muted-foreground">{label}</span><span className="wrap-anywhere"><Name d={d} /></span></Link>;

function Text({ w, doc, index }: { w: WorkDetail; doc: NamedDoc; index?: WikiIndex }) {
  const q = useQuery({ queryKey: ["doc", w.id, doc.path, doc.sha], queryFn: () => api<{ text: string }>(`/works/${w.id}/doc?path=${encodeURIComponent(doc.path)}`), refetchInterval: false });
  return <Load q={q}>{(d) => <Body w={w} doc={doc} index={index} text={d.text} />}</Load>;
}
function Body({ w, doc, index, text }: { w: WorkDetail; doc: NamedDoc; index?: WikiIndex; text: string }) {
  const mine = new Set(w.docs.map((d) => d.path)), paths = [...new Set([...mine, ...(index?.docs.map((d) => d.path) ?? [])])], heads = headings(text).filter((h) => h.depth < 4);
  useHeadingLink();
  // ลิงก์ไปเอกสารของงานนี้อ่านต่อในหน้าเดิม นอกนั้นไปคลังเอกสารของโปรเจกต์
  const link = (p: string, hash: string | null) => mine.has(p) ? docHref(w.id, p, hash) : `/docs/${w.projectId}?${new URLSearchParams({ path: p })}${hash ? `#${encodeURIComponent(hash)}` : ""}`;
  return <>
    {heads.length > 2 && <details className="mb-5 border-y"><summary className="min-h-11 cursor-pointer py-2.5">{t("หัวข้อในหน้านี้", "On this page")}</summary><Outline heads={heads} /></details>}
    <WikiText text={choices(text)} from={doc.path} paths={paths} images={index?.images ?? []} imageUrl={(p) => fileUrl(w.projectId, p)} link={link} />
  </>;
}
