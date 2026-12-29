"use client";
import { useQuery } from "@tanstack/react-query";
import { Empty, Load, PageHead, Panel } from "@/components/bits";
import { GateList } from "@/components/gate-list";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import type { GateItem } from "@/lib/types";

export default function Page() {
  const q = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const { keep } = useProject();
  return (
    <>
      <PageHead title="รออนุมัติ" />
      <Load q={q}>{(all) => {
        const xs = keep(all), mine = xs.filter((g) => g.mine), rest = xs.filter((g) => !g.mine);
        return (
          <>
            {mine.length ? <GateList items={mine} /> : <Empty title="ไม่มีเรื่องรอคุณ" />}
            {rest.length > 0 && <Panel><h2 className="mb-1 text-lg font-semibold">รอคนอื่นหรือรอ agent</h2><GateList items={rest} /></Panel>}
          </>
        );
      }}</Load>
    </>
  );
}
