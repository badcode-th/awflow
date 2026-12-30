"use client";
import { msg } from "@/lib/messages";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton } from "@/components/bits";
import { DeliverySteps, deliveryStep } from "@/components/delivery-steps";
import { NextItem } from "@/components/next-item";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ApiError, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { readinessLevel } from "@/lib/readiness";
import { latestReviews } from "@/lib/review";
import type { GateDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

export function ApprovalBox({ gate: g, digest, version, outdated, onRefresh }: { gate: GateDetail; digest: string; version: number; outdated: boolean; onRefresh: () => void }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false), [note, setNote] = useState(""), [confirming, setConfirming] = useState(false), [password, setPassword] = useState("");
  const [warning, setWarning] = useState(false);
  const fresh = g.comments.filter((c) => !c.sent);
  // กดครั้งเดียวย้อนไม่ได้ จึงถามซ้ำเฉพาะตอนที่มีข้อที่ควรดู หรือมีความเห็นที่จะไม่ถูกส่ง
  const unready = !!g.readiness && readinessLevel(g.readiness, latestReviews(g.docs)) !== "ready", risky = unready || fresh.length > 0;
  const settle = { onSettled: () => qc.invalidateQueries(), onError: (e: Error) => { toast.error(e.message); } };
  const decide = useMutation({ mutationFn: (kind: "approve" | "change") => post(`/gates/${g.id}/decide`, { kind, digest, note, comments: kind === "change" ? fresh.map((c) => c.id) : [], ...(password && { password }) }), ...settle,
    onError: (e: Error) => { if (e instanceof ApiError && e.code === "password") setConfirming(true); else toast.error(e.message); },
    onSuccess: () => { setAsking(false); setConfirming(false); setNote(""); }, onSettled: () => { setPassword(""); return qc.invalidateQueries(); } });
  const retry = useMutation({ mutationFn: () => post(`/deliveries/${g.delivery!.id}/retry`), ...settle });
  return (
    <aside aria-label={t("การอนุมัติขั้นนี้", "Approval")} className="sticky bottom-0 z-10 -mx-4 grid gap-4 border-t bg-background p-3 md:mx-0 md:rounded-md md:border md:p-5 lg:col-start-2 xl:top-6 xl:bottom-auto xl:col-start-auto">
            <ul className="hidden gap-2 xl:grid">{g.approvals.map((a) => (
        <li key={a.roles.join()} className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{a.roles.join(t(" หรือ ", " or "))}</span><span className={a.by ? "text-ok" : "text-muted-foreground"}>{a.by ? t(`${a.by.name} ผ่านแล้ว ${fmtAt(a.by.at)}`, `${a.by.name} approved ${fmtAt(a.by.at)}`) : t("ยังรออยู่", "Waiting")}</span></li>
      ))}</ul>
      <div aria-live="polite">{g.delivery && <DeliverySteps done={deliveryStep(g.delivery.status)} />}{state()}</div>
      <p className="hidden text-sm text-muted-foreground xl:block">{t("ฉบับ", "Version")}{" "}{version}{" "}{t("รหัส", "code")}{" "}{digest.slice(0, 7)}{g.machine ? <><br />{t("เครื่อง", "Machine")}{" "}{g.machine} {g.online ? t("ออนไลน์", "Online") : t("ออฟไลน์", "Offline")}</> : !g.demo && <><br />{t("ไม่รู้ว่าแชตอยู่เครื่องไหน", "Unknown machine for this chat")}</>}</p>
    </aside>
  );

  function state() {
    const d = g.delivery;
    if (g.closedAt) return g.outcome === "approved" ? <Say title={t("agent รับไปทำต่อแล้ว", "The agent has it and is working")} ok>{t("AI-DLC บันทึกการอนุมัติเมื่อ", "AI-DLC recorded the approval")}{" "}{fmtAt(g.closedAt)}</Say>
      : g.outcome === "changed" ? <Say title={t("agent รับคำขอแก้ไขแล้ว", "The agent has your change request")} ok>{t("เมื่อแก้เสร็จ เรื่องนี้จะกลับมาที่หน้างานของฉัน", "It comes back to My work when the changes are done")}</Say>
      : <Say title={t("ขั้นนี้ไม่รออนุมัติแล้ว", "This stage is no longer waiting")}>{t("AI-DLC ปิดไปโดยไม่บอกผล", "AI-DLC closed it without saying why")}</Say>;
    if (d?.status === "failed") return (
      <Say title={d.kind === "approve" ? t("agent ยังไม่ได้รับการอนุมัติ", "The agent has not received the approval") : t("agent ยังไม่ได้รับคำขอแก้ไข", "The agent has not received the change request")} bad>{msg(d.error ?? "")}<br />{t("ผลที่คุณกดยังอยู่ ลองส่งอีกครั้ง หรือให้เจ้าของงานพิมพ์ยืนยันในแชต", "Your decision is kept. Send it again, or ask the owner to confirm in the chat")}
        {g.canRetry && <BigButton className="mt-3 w-full" disabled={retry.isPending} onClick={() => retry.mutate()}>{t("ส่งอีกครั้ง", "Send again")}</BigButton>}</Say>
    );
    if (d?.status === "held") return <Say title={d.kind === "approve" ? t("อนุมัติแล้ว รอเจ้าของเครื่อง", "Approved. Waiting for the machine owner") : t("ขอแก้ไขแล้ว รอเจ้าของเครื่อง", "Changes requested. Waiting for the machine owner")}>{t("เจ้าของเครื่อง", "Machine owner")}{" "}{g.machine}{" "}{t("ขอดูข้อความก่อนส่งให้ agent", "wants to see messages before the agent gets them")}<NextItem current={g.id} className="mt-3 w-full" /></Say>;
    if (d?.status === "sent") return <Say title={t("ส่งเข้าแชตแล้ว รอ agent", "Sent to the chat. Waiting for the agent")}>{t("รอ AI-DLC บันทึกผล", "Waiting for AI-DLC to record it")}</Say>;
    if (d?.status === "queued" && d.chatOpen && d.behind && g.online) return (
      <Say title={t("รอ pull ก่อนส่ง", "Waiting for a pull")}>{t(`เครื่อง ${g.machine} ตามหลัง remote ${d.behind} commit เมื่อ pull แล้วจะส่งให้เอง`, `${g.machine} is ${d.behind} commits behind the remote. It is sent after a pull`)}
        {g.canRetry && <BigButton variant="outline" className="mt-3 w-full" disabled={retry.isPending} onClick={() => retry.mutate()}>{t("ส่งเลยโดยไม่รอ", "Send now")}</BigButton>}<NextItem current={g.id} className="mt-3 w-full" /></Say>
    );
    if (d?.status === "queued" && d.chatOpen && g.online) return (
      <Say title={d.kind === "approve" ? t("อนุมัติแล้ว รอปิดแชต", "Approved. Waiting for the chat to close") : t("ขอแก้ไขแล้ว รอปิดแชต", "Changes requested. Waiting for the chat to close")}>{t("แชตของงานนี้ยังเปิดอยู่บนเครื่อง", "The chat for this work is still open on")}{" "}{g.machine}{" "}{t("เราเตือนเจ้าของเครื่องแล้ว ปิดแชตเมื่อไรจะส่งให้เอง", "The owner has been told. It is sent once the chat is closed")}
        {g.canRetry && <BigButton variant="outline" className="mt-3 w-full" disabled={retry.isPending} onClick={() => retry.mutate()}>{t("ส่งเลยโดยไม่รอ", "Send now")}</BigButton>}<NextItem current={g.id} className="mt-3 w-full" /></Say>
    );
    if (d?.status === "queued") return g.online ? <Say title={d.kind === "approve" ? t("อนุมัติแล้ว กำลังส่ง", "Approved. Sending") : t("ส่งความเห็นแล้ว", "Comments sent")}>{t("เครื่อง", "Machine")}{" "}{g.machine}{" "}{t("จะรับไปทำต่อ", "will pick it up")}<NextItem current={g.id} className="mt-3 w-full" /></Say>
      : <Say title={d.kind === "approve" ? t("อนุมัติแล้ว รอเครื่องออนไลน์", "Approved. Waiting for the machine") : t("ขอแก้ไขแล้ว รอเครื่องออนไลน์", "Changes requested. Waiting for the machine")}>{g.demo ? t("นี่คือข้อมูลตัวอย่าง จึงไม่มีเครื่องมารับ", "This is sample data, so no machine will pick it up") : t(`ติดต่อล่าสุด ${fmtAt(g.lastSeenAt)} เมื่อเปิดเครื่อง agent จะทำต่อเอง`, `Last seen ${fmtAt(g.lastSeenAt)}. The agent continues when the machine is on`)}<NextItem current={g.id} className="mt-3 w-full" /></Say>;
    if (outdated) return <Say title={t("มีฉบับใหม่กว่าที่คุณอ่าน", "There is a newer version than the one you read")}>{t("อ่านส่วนที่เปลี่ยนก่อน แล้วจึงอนุมัติ", "Read what changed before you approve")}<BigButton className="mt-3 w-full" onClick={onRefresh}>{t("ดูฉบับใหม่", "Show new version")}</BigButton></Say>;
    if (!g.canDecide) return <Say title={t(`ขั้นนี้รอ ${g.approvals.filter((a) => !a.by).map((a) => a.roles.join(t(" หรือ ", " or "))).join(t(" และ ", " and "))}`, `Waiting for ${g.approvals.filter((a) => !a.by).map((a) => a.roles.join(t(" หรือ ", " or "))).join(t(" และ ", " and "))}`)}>{t("คุณอ่านเอกสารได้ แต่กดอนุมัติไม่ได้", "You can read the documents but not approve")}</Say>;
    if (asking) return (
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); decide.mutate("change"); }}>
        <label htmlFor="note" className="font-medium">{t("อยากให้แก้อะไร", "What should change")}</label>
        <Textarea id="note" autoFocus required={!fresh.length} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-28 text-base" />
        {fresh.length > 0 && <p className="text-[15px]">{t("ส่งความเห็นในเอกสาร", "Also sends your")}{" "}{fresh.length}{" "}{t("ข้อไปด้วย", fresh.length === 1 ? "comment in the documents" : "comments in the documents")}</p>}
        <BigButton type="submit" disabled={decide.isPending || (!note.trim() && !fresh.length)}>{t("ส่งให้ agent แก้", "Send to agent")}</BigButton>
        <BigButton type="button" variant="outline" onClick={() => setAsking(false)}>{t("กลับ", "Back")}</BigButton>
      </form>
    );
    if (confirming && g.mine) return (
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); decide.mutate("approve"); }}>
        <label htmlFor="confirm" className="font-medium">{t("ใส่รหัสผ่านเพื่ออนุมัติ", "Enter your password to approve")}</label>
        <Input id="confirm" type="password" autoFocus required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="h-11 text-base" />
        <BigButton type="submit" className="bg-ok hover:bg-ok/90" disabled={decide.isPending || !password}>{t("อนุมัติ", "Approve")}</BigButton>
        <BigButton type="button" variant="outline" onClick={() => { setConfirming(false); setPassword(""); }}>{t("กลับ", "Back")}</BigButton>
      </form>
    );
    if (warning && g.mine) return (
      <div className="grid gap-3">
        <p className="font-medium">{t("อนุมัติเลยไหม กดแล้วย้อนกลับไม่ได้", "Approve now? This cannot be undone")}</p>
        {unready && <p className="text-[15px] text-wait">{t("ยังมีข้อที่ควรดูก่อน อยู่เหนือเอกสาร", "There are points to check above the document")}</p>}
        {fresh.length > 0 && <p className="text-[15px] text-wait">{t(`ความเห็น ${fresh.length} ข้อจะไม่ถูกส่งให้ agent`, `Comments the agent will not get: ${fresh.length}`)}</p>}
        <BigButton className="bg-ok hover:bg-ok/90" disabled={decide.isPending} onClick={() => { setWarning(false); decide.mutate("approve"); }}>{t("ยืนยันการอนุมัติ", "Confirm approval")}</BigButton>
        <BigButton variant="outline" onClick={() => setWarning(false)}>{t("กลับ", "Back")}</BigButton>
      </div>
    );
    const waiting = ` ${g.approvals.filter((a) => !a.by).map((a) => a.roles.join(t(" หรือ ", " or "))).join(t(" และ ", " and "))}`;
    return (
      <div className="grid gap-3">
        {g.blocked === "owner" ? <p>{t("นี่คืองานของคุณ ต้องให้คนอื่นอนุมัติ คุณขอแก้ไขได้", "This is your own work. Someone else must approve it. You can request changes")}</p> : g.blocked === "used" ? <p className="text-ok">{t("คุณอนุมัติแล้ว รอ", "You approved. Waiting for")}{waiting}</p> : !g.mine && <p>{t("บทบาทของคุณผ่านแล้ว รอ", "Your role is done. Waiting for")}{waiting}</p>}
        {g.mine && g.onBehalfOf && <p>{t("คุณกดแทน", "You are acting for")}{" "}{g.onBehalfOf}</p>}
        {g.mine && !g.online && !g.demo && <p className="text-[15px] text-wait">{t("เครื่องออฟไลน์อยู่ กดได้เลย agent จะทำต่อเมื่อเครื่องกลับมา", "The machine is offline. You can decide now and the agent continues when it is back")}</p>}
        {g.mine && fresh.length > 0 && <p className="text-[15px]">{t("มีความเห็นในเอกสาร", "The documents have")}{" "}{fresh.length}{" "}{t("ข้อ ถ้ากดอนุมัติ ความเห็นจะไม่ถูกส่งให้ agent", "comments. If you approve, the agent will not get them")}</p>}
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-1">
          {g.mine && <BigButton className="bg-ok hover:bg-ok/90" disabled={decide.isPending} onClick={() => (risky ? setWarning(true) : decide.mutate("approve"))}>{t("อนุมัติ", "Approve")}</BigButton>}
          <BigButton variant="outline" disabled={decide.isPending} onClick={() => setAsking(true)}>{t("ขอแก้ไข", "Request changes")}</BigButton>
        </div>
      </div>
    );
  }
}
function Say({ title, children, ok, bad }: { title: string; children: React.ReactNode; ok?: boolean; bad?: boolean }) {
  return <div><p className={`font-semibold ${ok ? "text-ok" : bad ? "text-bad" : ""}`}>{title}</p><div className="text-[15px]">{children}</div></div>;
}
