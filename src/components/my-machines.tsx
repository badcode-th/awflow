"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, Head, Line, Load, Panel, Pill, Two } from "@/components/bits";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { Accepts, MyMachines as Data } from "@/lib/types";

const ACCEPTS: [Accepts, string][] = [["all", "ทุกอย่างที่ทีมส่งมา"], ["choices", "ให้ฉันดูก่อนถ้ามีข้อความพิมพ์เอง"], ["ask", "ให้ฉันดูก่อนทุกครั้ง"]];

export function MyMachines() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-machines"], queryFn: () => api<Data>("/me/machines") });
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Load q={q}>{(d) => <>
      {d.held.length > 0 && <Panel id="held"><Head title="ข้อความที่รอคุณยอมให้ส่ง" />
        {d.held.map((h) => <div key={h.id} className="grid gap-3 border-b py-4">
          <p><span className="font-medium">{h.from}</span> ส่งถึง agent บนเครื่อง {h.machine} <Link href={h.href} className="underline underline-offset-3">{h.work}</Link> <span className="text-muted-foreground">{fmtAt(h.at)}</span></p>
          <p className="max-w-prose bg-muted p-3 whitespace-pre-line wrap-anywhere">{h.message}</p>
          <div className="flex gap-3"><BigButton disabled={act.isPending} onClick={() => act.mutate(() => post(`/me/held/${h.id}`, { send: true }))}>ส่งให้ agent</BigButton><BigButton variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => post(`/me/held/${h.id}`, { send: false }))}>ไม่ส่ง</BigButton></div>
        </div>)}
      </Panel>}
      <Panel><Head title="เครื่องของฉัน" sub="เลือกว่าข้อความจากเว็บเข้า agent ของคุณได้เลย หรือให้คุณดูก่อน" />
        {!d.machines.length && <p className="py-2 text-muted-foreground">ยังไม่มีเครื่องที่จับคู่ไว้</p>}
        {d.machines.map((m) => <Line key={m.id} main={<Two top={m.name} sub={<>{m.project} <Pill text={m.online ? "ออนไลน์" : `ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`} tone={m.online ? "ok" : "plain"} /></>} />}>
          <Choose className="w-full sm:w-80" label="ข้อความจากคนอื่น" value={m.accepts} options={ACCEPTS} onChange={(accepts) => act.mutate(() => api(`/machines/${m.id}`, { method: "PATCH", body: { accepts } }), { onSuccess: () => { toast.success("บันทึกแล้ว"); } })} /></Line>)}
      </Panel>
    </>}</Load>
  );
}
