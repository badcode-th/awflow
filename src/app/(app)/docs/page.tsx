"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { DemoTag, Load, PageHead } from "@/components/bits";
import { FirstRun } from "@/components/first-run";
import { useProject } from "@/components/shell";
import { Wiki } from "@/components/wiki";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { ProjectItem } from "@/lib/types";

/** เลือกโปรเจกต์ไว้แล้ว หรือมีโปรเจกต์เดียว เปิดเอกสารได้เลย */
export default function Page() {
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") }), { project } = useProject();
  return <Load q={q}>{(ps) => {
    if (!ps.length) return <FirstRun />;
    const one = project ?? (ps.length === 1 ? ps[0].id : null);
    return one ? <Wiki key={one} project={one} /> : <><PageHead title={t("เอกสาร", "Documents")} />
      <ul className="border-t">{ps.map((p) => <li key={p.id} className="relative border-b py-3 hover:bg-muted"><Link href={`/docs/${p.id}`} className="font-medium after:absolute after:inset-0">{p.name}</Link> {p.demo && <DemoTag />}</li>)}</ul></>;
  }}</Load>;
}
