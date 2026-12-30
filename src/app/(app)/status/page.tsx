"use client";
import { OldConnector } from "@/components/connector-help";
import { msg } from "@/lib/messages";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Load, PageHead, Panel, Pill, Two } from "@/components/bits";
import { Paged } from "@/components/paged";
import { ReviewStats } from "@/components/review-stats";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { StatusView } from "@/lib/types";
import { t } from "@/lib/i18n";

export default function Page() {
  const q = useQuery({ queryKey: ["status"], queryFn: () => api<StatusView>("/status") });
  const qc = useQueryClient();
  const retry = useMutation({ mutationFn: (id: string) => post(`/deliveries/${id}/retry`), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  return (
    <><PageHead title={t("สถานะระบบ", "System status")} />
      <Load q={q}>{(d) => <>
        <Panel><h2 className="mb-1 text-lg font-semibold">{t("กดแล้วแต่ agent ยังไม่ได้รับ", "Decided, but the agent has not received it")}</h2>
          {!d.stuck.length && <p className="text-muted-foreground">{t("ไม่มี", "None")}</p>}
          <Paged items={d.stuck} size={20}>{(rows) => rows.map((g) => <div key={g.id} className="flex flex-wrap items-center gap-4 py-1.5">
            <div className="min-w-60 flex-1"><Two top={<Link href={`/gates/${g.id}`} className="underline decoration-zinc-300 underline-offset-4">{g.work}</Link>} sub={`${stageName(g.stage)}${g.delivery?.error ? `: ${msg(g.delivery.error)}` : ""}`} /></div><Pill {...gateLabel(g)} />
            {g.delivery?.status === "failed" && <BigButton variant="outline" disabled={retry.isPending} onClick={() => retry.mutate(g.delivery!.id)}>{t("ส่งอีกครั้ง", "Send again")}</BigButton>}</div>)}</Paged>
        </Panel>
        <Panel><h2 className="mb-1 text-lg font-semibold">{t("เครื่อง", "Machines")}</h2>
          {!d.machines.length && <p className="text-muted-foreground">{t("ยังไม่มี เพิ่มได้ในหน้าสิทธิ์และเครื่อง", "None yet. Add one in Access and machines")}</p>}
          <Paged items={d.machines} size={20}>{(rows) => rows.map((m) => <div key={m.id} className="flex flex-wrap items-center gap-4 py-1.5"><div className="min-w-60 flex-1"><Two top={m.name} sub={t(`${m.project}, ติดต่อล่าสุด ${fmtAt(m.lastSeenAt)}`, `${m.project}, last seen ${fmtAt(m.lastSeenAt)}`)} /></div><OldConnector show={m.outdated} /><Pill text={m.online ? t("ออนไลน์", "Online") : t("ออฟไลน์", "Offline")} tone={m.online ? "ok" : "plain"} /></div>)}</Paged>
        </Panel>
        {d.mail && <Panel><h2 className="text-lg font-semibold">{t("อีเมล", "Email")}</h2>
          {!d.mail.available ? <p className="text-muted-foreground">{t("ยังไม่ได้ตั้งค่า ดูวิธีใน README", "Not set up. See the README")}</p> : <p className={d.mail.lastError ? "text-bad" : "text-muted-foreground"}>{d.mail.lastError ? t(`ส่งไม่สำเร็จ: ${d.mail.lastError}`, `Sending failed: ${d.mail.lastError}`) : d.mail.waiting ? t(`รอส่ง ${d.mail.waiting} ฉบับ`, `${d.mail.waiting} waiting to be sent`) : t("พร้อมใช้", "Working")}</p>}</Panel>}
        <Panel><h2 className="text-lg font-semibold">GitLab</h2><p className="text-muted-foreground">{t("ยังไม่ได้เชื่อม", "Not connected yet")}</p></Panel>
      </>}</Load>
      <ReviewStats /></>
  );
}
