"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, LinkButton } from "@/components/bits";
import { Textarea } from "@/components/ui/textarea";
import { post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { GateDetail } from "@/lib/types";

export function ApprovalBox({ gate: g, digest, version, outdated, onRefresh }: { gate: GateDetail; digest: string; version: number; outdated: boolean; onRefresh: () => void }) {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false), [note, setNote] = useState("");
  const settle = { onSettled: () => qc.invalidateQueries(), onError: (e: Error) => { toast.error(e.message); } };
  const decide = useMutation({ mutationFn: (kind: "approve" | "change") => post(`/gates/${g.id}/decide`, { kind, digest, note }), ...settle, onSuccess: () => { setAsking(false); setNote(""); } });
  const retry = useMutation({ mutationFn: () => post(`/deliveries/${g.delivery!.id}/retry`), ...settle });
  return (
    <aside aria-label="การอนุมัติขั้นนี้" className="sticky bottom-0 z-10 -mx-4 grid gap-4 border-t bg-background p-4 md:mx-0 md:rounded-md md:border md:p-5 lg:col-start-2 xl:top-6 xl:bottom-auto xl:col-start-auto">
            <ul className="hidden gap-2 md:grid">{g.approvals.map((a) => (
        <li key={a.roles.join()} className="flex flex-wrap justify-between gap-x-3"><span className="font-medium">{a.roles.join(" หรือ ")}</span><span className={a.by ? "text-ok" : "text-muted-foreground"}>{a.by ? `${a.by.name} ผ่านแล้ว ${fmtAt(a.by.at)}` : "ยังรออยู่"}</span></li>
      ))}</ul>
      <div aria-live="polite">{state()}</div>
      <p className="hidden text-sm text-muted-foreground md:block">ฉบับ {version} รหัส {digest.slice(0, 7)}{g.machine ? <><br />เครื่อง {g.machine} {g.online ? "ออนไลน์" : "ออฟไลน์"}</> : !g.demo && <><br />ไม่รู้ว่าแชตอยู่เครื่องไหน</>}</p>
    </aside>
  );

  function state() {
    const d = g.delivery;
    if (g.closedAt) return g.outcome === "approved" ? <Say title="agent รับไปทำต่อแล้ว" ok>AI-DLC บันทึกการอนุมัติเมื่อ {fmtAt(g.closedAt)}</Say>
      : g.outcome === "changed" ? <Say title="agent รับคำขอแก้ไขแล้ว" ok>เมื่อแก้เสร็จ เรื่องนี้จะกลับมาที่รายการรออนุมัติ</Say>
      : <Say title="ขั้นนี้ไม่รออนุมัติแล้ว">AI-DLC ปิดไปโดยไม่บอกผล</Say>;
    if (d?.status === "failed") return (
      <Say title={d.kind === "approve" ? "agent ยังไม่ได้รับการอนุมัติ" : "agent ยังไม่ได้รับคำขอแก้ไข"} bad>{d.error}<br />ผลที่คุณกดยังอยู่ ลองส่งอีกครั้ง หรือให้เจ้าของงานพิมพ์ยืนยันในแชต
        <BigButton className="mt-3 w-full" disabled={retry.isPending} onClick={() => retry.mutate()}>ส่งอีกครั้ง</BigButton></Say>
    );
    if (d?.status === "held") return <Say title={d.kind === "approve" ? "อนุมัติแล้ว รอเจ้าของเครื่อง" : "ขอแก้ไขแล้ว รอเจ้าของเครื่อง"}>เจ้าของเครื่อง {g.machine} ขอดูข้อความก่อนส่งให้ agent<Next /></Say>;
    if (d?.status === "sent") return <Say title="ส่งเข้าแชตแล้ว รอ agent">รอ AI-DLC บันทึกผล</Say>;
    if (d?.status === "queued") return g.online ? <Say title={d.kind === "approve" ? "อนุมัติแล้ว กำลังส่ง" : "ส่งความเห็นแล้ว"}>เครื่อง {g.machine} จะรับไปทำต่อ<Next /></Say>
      : <Say title={d.kind === "approve" ? "อนุมัติแล้ว รอเครื่องออนไลน์" : "ขอแก้ไขแล้ว รอเครื่องออนไลน์"}>{g.demo ? "นี่คือข้อมูลตัวอย่าง จึงไม่มีเครื่องมารับ" : `ติดต่อล่าสุด ${fmtAt(g.lastSeenAt)} เมื่อเปิดเครื่อง agent จะทำต่อเอง`}<Next /></Say>;
    if (outdated) return <Say title="มีฉบับใหม่กว่าที่คุณอ่าน">อ่านส่วนที่เปลี่ยนก่อน แล้วจึงอนุมัติ<BigButton className="mt-3 w-full" onClick={onRefresh}>ดูฉบับใหม่</BigButton></Say>;
    if (!g.canDecide) return <Say title={`ขั้นนี้รอ ${g.approvals.filter((a) => !a.by).map((a) => a.roles.join(" หรือ ")).join(" และ ")}`}>คุณอ่านเอกสารได้ แต่กดอนุมัติไม่ได้</Say>;
    if (asking) return (
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); decide.mutate("change"); }}>
        <label htmlFor="note" className="font-medium">อยากให้แก้อะไร</label>
        <Textarea id="note" autoFocus required maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-28 text-base" />
        <BigButton type="submit" disabled={decide.isPending || !note.trim()}>ส่งให้ agent แก้</BigButton>
        <BigButton type="button" variant="outline" onClick={() => setAsking(false)}>กลับ</BigButton>
      </form>
    );
    const waiting = ` ${g.approvals.filter((a) => !a.by).map((a) => a.roles.join(" หรือ ")).join(" และ ")}`;
    return (
      <div className="grid gap-3">
        {g.blocked === "owner" ? <p>นี่คืองานของคุณ ต้องให้คนอื่นอนุมัติ คุณขอแก้ไขได้</p> : g.blocked === "used" ? <p className="text-ok">คุณอนุมัติแล้ว รอ{waiting}</p> : !g.mine && <p>บทบาทของคุณผ่านแล้ว รอ{waiting}</p>}
        {g.mine && g.onBehalfOf && <p>คุณกดแทน {g.onBehalfOf}</p>}
        {g.mine && !g.online && !g.demo && <p className="text-[15px] text-wait">เครื่องออฟไลน์อยู่ กดได้เลย agent จะทำต่อเมื่อเครื่องกลับมา</p>}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-1">
          {g.mine && <BigButton className="bg-ok hover:bg-ok/90" disabled={decide.isPending} onClick={() => decide.mutate("approve")}>Approve</BigButton>}
          <BigButton variant="outline" disabled={decide.isPending} onClick={() => setAsking(true)}>ขอแก้ไข</BigButton>
        </div>
      </div>
    );
  }
}
const Next = () => <LinkButton href="/inbox" variant="outline" className="mt-3 w-full">ไปเรื่องถัดไป</LinkButton>;
function Say({ title, children, ok, bad }: { title: string; children: React.ReactNode; ok?: boolean; bad?: boolean }) {
  return <div><p className={`font-semibold ${ok ? "text-ok" : bad ? "text-bad" : ""}`}>{title}</p><div className="text-[15px]">{children}</div></div>;
}
