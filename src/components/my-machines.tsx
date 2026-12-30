"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { OldConnector, UpdateConnector } from "@/components/connector-help";
import { BigButton, Choose, Head, Line, Load, Panel, Pill, Two } from "@/components/bits";
import { Paged } from "@/components/paged";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { Accepts, MyMachines as Data } from "@/lib/types";
import { t } from "@/lib/i18n";

const ACCEPTS: [Accepts, string][] = [["all", t("ทุกอย่างที่ทีมส่งมา", "Everything the team sends")], ["choices", t("ให้ฉันดูก่อนถ้ามีข้อความพิมพ์เอง", "Show me first when someone typed text")], ["ask", t("ให้ฉันดูก่อนทุกครั้ง", "Always show me first")]];

export function MyMachines() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["my-machines"], queryFn: () => api<Data>("/me/machines") });
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  return (
    <Load q={q}>{(d) => <>
      {d.held.length > 0 && <Panel id="held"><Head title={t("ข้อความที่รอคุณยอมให้ส่ง", "Messages waiting for your OK")} />
        <Paged items={d.held} size={10}>{(rows) => rows.map((h) => <div key={h.id} className="grid gap-3 border-b py-4">
          <p><span className="font-medium">{h.from}</span>{" "}{t("ส่งถึง agent บนเครื่อง", "To the agent on")}{" "}{h.machine} <Link href={h.href} className="underline underline-offset-3">{h.work}</Link> <span className="text-muted-foreground">{fmtAt(h.at)}</span></p>
          <p className="max-w-prose bg-muted p-3 whitespace-pre-line wrap-anywhere">{h.message}</p>
          <div className="flex gap-3"><BigButton disabled={act.isPending} onClick={() => act.mutate(() => post(`/me/held/${h.id}`, { send: true }))}>{t("ส่งให้ agent", "Send to agent")}</BigButton><BigButton variant="outline" disabled={act.isPending} onClick={() => act.mutate(() => post(`/me/held/${h.id}`, { send: false }))}>{t("ไม่ส่ง", "Do not send")}</BigButton></div>
        </div>)}</Paged>
      </Panel>}
      <Panel><Head title={t("เครื่องของฉัน", "My machines")} sub={t("เลือกว่าข้อความจากเว็บเข้า agent ของคุณได้เลย หรือให้คุณดูก่อน", "Choose whether messages from the web go straight to your agent, or you see them first")} />
        {!d.machines.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มีเครื่องที่จับคู่ไว้", "No paired machines yet")}</p>}
        <Paged items={d.machines} size={10}>{(rows) => rows.map((m) => <Line key={m.id} main={<Two top={m.name} sub={<>{m.project} <Pill text={m.online ? t("ออนไลน์", "Online") : t(`ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`, `Last seen ${fmtAt(m.lastSeenAt)}`)} tone={m.online ? "ok" : "plain"} /> <OldConnector show={m.outdated} /></>} />}>
          <Choose className="w-full sm:w-80" label={t("ข้อความจากคนอื่น", "Messages from others")} value={m.accepts} options={ACCEPTS} onChange={(accepts) => act.mutate(() => api(`/machines/${m.id}`, { method: "PATCH", body: { accepts } }), { onSuccess: () => { toast.success(t("บันทึกแล้ว", "Saved")); } })} /></Line>)}</Paged>
        <UpdateConnector show={d.machines.some((m) => m.outdated)} />
      </Panel>
    </>}</Load>
  );
}
