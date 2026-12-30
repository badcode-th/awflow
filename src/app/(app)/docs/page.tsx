"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { DemoTag, Empty, Load, PageHead } from "@/components/bits";
import { FirstRun } from "@/components/first-run";
import { Paged } from "@/components/paged";
import { Find } from "@/components/pick";
import { useProject } from "@/components/shell";
import { Wiki } from "@/components/wiki";
import { api } from "@/lib/api";
import { matches } from "@/lib/pick";
import { t } from "@/lib/i18n";
import type { ProjectItem } from "@/lib/types";

/** เลือกโปรเจกต์ไว้แล้ว หรือมีโปรเจกต์เดียว เปิดเอกสารได้เลย */
export default function Page() {
  const q = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") }), { project } = useProject(), [find, setFind] = useState("");
  return <Load q={q}>{(ps) => {
    if (!ps.length) return <FirstRun />;
    const shown = ps.filter((p) => matches(p.name, find));
    const one = project ?? (ps.length === 1 ? ps[0].id : null);
    return one ? <Wiki key={one} project={one} /> : <><PageHead title={t("เอกสาร", "Documents")} />
      {ps.length > 8 && <Find value={find} onChange={setFind} label={t("ค้นหาโปรเจกต์", "Search projects")} />}
      {!shown.length && <Empty title={t("ไม่พบรายการที่ค้นหา", "Nothing found")} />}
      <Paged key={find} items={shown} size={20}>{(rows) => <ul className="border-t">{rows.map((p) => <li key={p.id} className="relative border-b py-2.5 leading-snug md:py-1.5 md:text-[15px] hover:bg-muted"><Link href={`/docs/${p.id}`} className="font-medium after:absolute after:inset-0">{p.name}</Link> {p.demo && <DemoTag />}</li>)}</ul>}</Paged></>;
  }}</Load>;
}
