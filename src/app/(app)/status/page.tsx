"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Load, PageHead, Panel, Pill, Two } from "@/components/bits";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { StatusView } from "@/lib/types";

export default function Page() {
  const q = useQuery({ queryKey: ["status"], queryFn: () => api<StatusView>("/status") });
  const qc = useQueryClient();
  const retry = useMutation({ mutationFn: (id: string) => post(`/deliveries/${id}/retry`), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  return (
    <><PageHead title="สถานะระบบ" />
      <Load q={q}>{(d) => <>
        <Panel><h2 className="mb-1 text-lg font-semibold">กดแล้วแต่ agent ยังไม่ได้รับ</h2>
          {!d.stuck.length && <p className="text-muted-foreground">ไม่มี</p>}
          {d.stuck.map((g) => <div key={g.id} className="flex flex-wrap items-center gap-4 py-3">
            <div className="min-w-60 flex-1"><Two top={<Link href={`/gates/${g.id}`} className="underline decoration-zinc-300 underline-offset-4">{g.work}</Link>} sub={`${stageName(g.stage)}${g.delivery?.error ? `: ${g.delivery.error}` : ""}`} /></div><Pill {...gateLabel(g)} />
            {g.delivery?.status === "failed" && <BigButton variant="outline" disabled={retry.isPending} onClick={() => retry.mutate(g.delivery!.id)}>ส่งอีกครั้ง</BigButton>}</div>)}
        </Panel>
        <Panel><h2 className="mb-1 text-lg font-semibold">เครื่อง</h2>
          {!d.machines.length && <p className="text-muted-foreground">ยังไม่มี เพิ่มได้ในหน้าสิทธิ์และเครื่อง</p>}
          {d.machines.map((m) => <div key={m.id} className="flex flex-wrap items-center gap-4 py-3"><div className="min-w-60 flex-1"><Two top={m.name} sub={`${m.project}, ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`} /></div><Pill text={m.online ? "ออนไลน์" : "ออฟไลน์"} tone={m.online ? "ok" : "plain"} /></div>)}
        </Panel>
        <Panel><h2 className="text-lg font-semibold">GitLab</h2><p className="text-muted-foreground">ยังไม่ได้เชื่อม</p></Panel>
      </>}</Load></>
  );
}
