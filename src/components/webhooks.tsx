"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Head, Line, Panel, TextButton, Two } from "@/components/bits";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { Webhook, WebhookEvent } from "@/lib/types";
import { t } from "@/lib/i18n";

const EVENTS: [WebhookEvent, string][] = [["issue.opened", t("มีปัญหาใหม่จากระบบ", "A new problem is reported")], ["gate.opened", t("มีเรื่องรออนุมัติ", "Something is waiting for approval")], ["gate.closed", t("agent รับผลอนุมัติแล้ว", "The agent received a decision")], ["question.opened", t("agent มีคำถาม", "The agent has a question")], ["delivery.failed", t("ส่งผลให้ agent ไม่สำเร็จ", "A decision did not reach the agent")], ["waiting.reminder", t("มีเรื่องค้างนาน", "Something has waited too long")]];

/** แจ้งเตือนออกไปที่ Slack, Mattermost หรือระบบของทีม */
export function Webhooks({ projectId, items }: { projectId: string; items: Webhook[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<{ secret?: string } | null>(null), [url, setUrl] = useState(""), [events, setEvents] = useState<WebhookEvent[]>(["gate.opened", "question.opened", "waiting.reminder"]);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const add = () => act.mutate(async () => { const r = await post<{ secret: string }>(`/projects/${projectId}/webhooks`, { url, events }); setUrl(""); setOpen({ secret: r.secret }); });
  return (
    <Panel><Head title={t("แจ้งเตือนไประบบอื่น", "Send notifications elsewhere")} action={items.length < 5 && <BigButton variant="outline" onClick={() => setOpen({})}>{t("เพิ่ม", "Add")}</BigButton>} />
      {!items.length && <p className="py-2 text-muted-foreground">{t("ยังไม่มี ใช้ส่งแจ้งเตือนเข้า Slack, Mattermost หรือระบบของทีม", "None yet. Use it for Slack, Mattermost or your own system")}</p>}
      {items.map((w) => <Line key={w.id} main={<Two top={<span className="wrap-anywhere">{w.url}</span>} sub={<>{EVENTS.filter(([k]) => w.events.includes(k)).map(([, t]) => t).join(", ")}{w.lastError ? <span className="block text-bad">{t("ส่งไม่สำเร็จ", "Delivery failed")}{" "}{w.lastError}</span> : w.lastAt && <span className="block">{t("ส่งล่าสุด", "Last sent")}{" "}{fmtAt(w.lastAt)}</span>}</>} />}>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => post(`/webhooks/${w.id}/test`), { onSuccess: () => { toast.success(t("ส่งข้อความทดสอบแล้ว", "Test message sent")); } })}>{t("ทดสอบ", "Test")}</TextButton>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/webhooks/${w.id}`, { method: "PATCH", body: { enabled: !w.enabled } }))}>{w.enabled ? t("หยุดส่ง", "Stop") : t("เปิดอีกครั้ง", "Resume")}</TextButton>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/webhooks/${w.id}`, { method: "DELETE" }))}>{t("ลบ", "Delete")}</TextButton></Line>)}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="sm:max-w-lg">
        {open?.secret ? <><DialogHeader><DialogTitle>{t("เพิ่มแล้ว", "Added")}</DialogTitle><DialogDescription className="text-base">{t("รหัสนี้ใช้ตรวจว่าข้อความมาจาก awflow จริง แสดงครั้งเดียว ถ้าใช้ Slack หรือ Mattermost ไม่ต้องเก็บ", "Use this secret to check that a message really came from awflow. It is shown once. Slack and Mattermost do not need it")}</DialogDescription></DialogHeader><code className="block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{open.secret}</code><BigButton onClick={() => setOpen(null)}>{t("ปิด", "Close")}</BigButton></>
          : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); add(); }}><DialogHeader><DialogTitle>{t("เพิ่มที่แจ้งเตือน", "Add webhook")}</DialogTitle><DialogDescription className="text-base">{t("ส่งเฉพาะชื่องาน ขั้น และลิงก์ ไม่ส่งเนื้อหาเอกสาร", "Sends only the work name, stage and link, never document text")}</DialogDescription></DialogHeader>
            <label className="grid gap-1 font-medium">{t("ที่อยู่ webhook", "Webhook address")}<Input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.slack.com/services/..." className="h-11 text-base md:h-10" /></label>
            <fieldset><legend className="font-medium">{t("ส่งเมื่อ", "Send when")}</legend>{EVENTS.map(([k, t]) => <Check key={k} label={t} checked={events.includes(k)} onChange={(on) => setEvents(on ? [...events, k] : events.filter((x) => x !== k))} />)}</fieldset>
            <BigButton type="submit" disabled={act.isPending || !events.length}>{t("เพิ่ม", "Add")}</BigButton></form>}
      </DialogContent></Dialog>
    </Panel>
  );
}
