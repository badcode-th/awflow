"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { Head, Load } from "@/components/bits";
import { api } from "@/lib/api";
import { layout } from "@/lib/graph";
import { t } from "@/lib/i18n";
import type { WikiGraph as Graph, WikiItem } from "@/lib/types";

const MAX = 300;
/** จุดคือเอกสาร เส้นคือลิงก์ จุดใหญ่คือหน้าที่มีลิงก์มาก ชี้เพื่อดูเฉพาะที่เกี่ยวกัน */
export function WikiGraph({ project, docs }: { project: string; docs: WikiItem[] }) {
  const q = useQuery({ queryKey: ["wiki-graph", project], queryFn: () => api<Graph>(`/projects/${project}/wiki/graph`), refetchInterval: 60_000 });
  return <section className="min-w-0"><Head title={t("กราฟของเอกสาร", "Document graph")} action={<Link href={`/docs/${project}`} className="flex min-h-11 items-center underline underline-offset-3">{t("ดูเป็นรายการ", "Show as a list")}</Link>} /><Load q={q}>{(g) => <Drawing project={project} docs={docs} links={g.links} />}</Load></section>;
}
function Drawing({ project, docs, links }: { project: string; docs: WikiItem[]; links: Graph["links"] }) {
  const router = useRouter(), [on, setOn] = useState<string | null>(null);
  const { shown, alone, spots } = useMemo(() => {
    const count = new Map<string, number>(); for (const [a, b] of links) for (const x of [a, b]) count.set(x, (count.get(x) ?? 0) + 1);
    const linked = docs.filter((d) => count.has(d.path)).toSorted((a, b) => count.get(b.path)! - count.get(a.path)!), shown = linked.slice(0, MAX);
    return { shown: shown.map((d) => ({ ...d, n: count.get(d.path)! })), alone: docs.length - linked.length, spots: layout(shown.map((d) => d.path), links) };
  }, [docs, links]);
  const near = useMemo(() => new Set(on ? [on, ...links.filter((l) => l.includes(on)).flat()] : []), [on, links]);
  if (!shown.length) return <p className="py-3 text-muted-foreground">{t("ยังไม่มีเอกสารที่ลิงก์ถึงกัน", "No documents link to each other yet")}</p>;
  const lines = links.filter(([a, b]) => spots.has(a) && spots.has(b)), open = (path: string) => router.push(`/docs/${project}?${new URLSearchParams({ path })}`);
  return (
    <>
      <svg viewBox="0 0 1000 700" className="mt-3 w-full touch-manipulation" role="group" aria-label={t("กราฟของเอกสาร", "Document graph")}>
        {lines.map(([a, b]) => { const p = spots.get(a)!, r = spots.get(b)!, hot = on === a || on === b; return <line key={`${a} ${b}`} x1={p.x} y1={p.y} x2={r.x} y2={r.y} className={hot ? "stroke-foreground" : "stroke-zinc-300"} strokeWidth={hot ? 2 : 1} opacity={on && !hot ? 0.3 : 1} />; })}
        {shown.map((d) => { const p = spots.get(d.path)!, r = 5 + Math.min(9, Math.sqrt(d.n) * 2), hot = near.has(d.path); return (
          <a key={d.path} href={`/docs/${project}?${new URLSearchParams({ path: d.path })}`} aria-label={d.title} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); open(d.path); }} onMouseEnter={() => setOn(d.path)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(d.path)} onBlur={() => setOn(null)} style={{ opacity: on && !hot ? 0.3 : 1 }} className="outline-none">
            <circle cx={p.x} cy={p.y} r={Math.max(r, 14)} fill="transparent" /><circle cx={p.x} cy={p.y} r={r} className={on === d.path ? "fill-info" : "fill-foreground"} />
            {(on ? hot : shown.length <= 25 || d.n >= 6) && <text x={p.x} y={p.y - r - 6} textAnchor="middle" className="fill-foreground text-[15px]" paintOrder="stroke" stroke="var(--background)" strokeWidth={4}>{d.title.length > 32 ? `${d.title.slice(0, 31)}…` : d.title}</text>}
          </a>); })}
      </svg>
      {alone > 0 && <p className="text-[15px] text-muted-foreground">{t(`อีก ${alone} หน้าไม่มีลิงก์ จึงไม่อยู่ในกราฟ`, `${alone} pages have no links, so they are not in the graph`)}</p>}
    </>
  );
}
