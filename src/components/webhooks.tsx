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

const EVENTS: [WebhookEvent, string][] = [["gate.opened", "มีเรื่องรออนุมัติ"], ["gate.closed", "agent รับผลอนุมัติแล้ว"], ["question.opened", "agent มีคำถาม"], ["delivery.failed", "ส่งผลให้ agent ไม่สำเร็จ"]];

/** แจ้งเตือนออกไปที่ Slack, Mattermost หรือระบบของทีม */
export function Webhooks({ projectId, items }: { projectId: string; items: Webhook[] }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<{ secret?: string } | null>(null), [url, setUrl] = useState(""), [events, setEvents] = useState<WebhookEvent[]>(["gate.opened", "question.opened"]);
  const act = useMutation({ mutationFn: (fn: () => Promise<unknown>) => fn(), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const add = () => act.mutate(async () => { const r = await post<{ secret: string }>(`/projects/${projectId}/webhooks`, { url, events }); setUrl(""); setOpen({ secret: r.secret }); });
  return (
    <Panel><Head title="แจ้งเตือนไประบบอื่น" action={items.length < 5 && <BigButton variant="outline" onClick={() => setOpen({})}>เพิ่ม</BigButton>} />
      {!items.length && <p className="py-2 text-muted-foreground">ยังไม่มี ใช้ส่งแจ้งเตือนเข้า Slack, Mattermost หรือระบบของทีม</p>}
      {items.map((w) => <Line key={w.id} main={<Two top={<span className="wrap-anywhere">{w.url}</span>} sub={<>{EVENTS.filter(([k]) => w.events.includes(k)).map(([, t]) => t).join(", ")}{w.lastError ? <span className="block text-bad">ส่งไม่สำเร็จ {w.lastError}</span> : w.lastAt && <span className="block">ส่งล่าสุด {fmtAt(w.lastAt)}</span>}</>} />}>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => post(`/webhooks/${w.id}/test`), { onSuccess: () => { toast.success("ส่งข้อความทดสอบแล้ว"); } })}>ทดสอบ</TextButton>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/webhooks/${w.id}`, { method: "PATCH", body: { enabled: !w.enabled } }))}>{w.enabled ? "หยุดส่ง" : "เปิดอีกครั้ง"}</TextButton>
        <TextButton disabled={act.isPending} onClick={() => act.mutate(() => api(`/webhooks/${w.id}`, { method: "DELETE" }))}>ลบ</TextButton></Line>)}
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="sm:max-w-lg">
        {open?.secret ? <><DialogHeader><DialogTitle>เพิ่มแล้ว</DialogTitle><DialogDescription className="text-base">รหัสนี้ใช้ตรวจว่าข้อความมาจาก awflow จริง แสดงครั้งเดียว ถ้าใช้ Slack หรือ Mattermost ไม่ต้องเก็บ</DialogDescription></DialogHeader><code className="block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{open.secret}</code><BigButton onClick={() => setOpen(null)}>ปิด</BigButton></>
          : <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); add(); }}><DialogHeader><DialogTitle>เพิ่มที่แจ้งเตือน</DialogTitle><DialogDescription className="text-base">ส่งเฉพาะชื่องาน ขั้น และลิงก์ ไม่ส่งเนื้อหาเอกสาร</DialogDescription></DialogHeader>
            <label className="grid gap-1 font-medium">ที่อยู่ webhook<Input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className="h-11 text-base md:h-10" /></label>
            <fieldset><legend className="font-medium">ส่งเมื่อ</legend>{EVENTS.map(([k, t]) => <Check key={k} label={t} checked={events.includes(k)} onChange={(on) => setEvents(on ? [...events, k] : events.filter((x) => x !== k))} />)}</fieldset>
            <BigButton type="submit" disabled={act.isPending || !events.length}>เพิ่ม</BigButton></form>}
      </DialogContent></Dialog>
    </Panel>
  );
}
