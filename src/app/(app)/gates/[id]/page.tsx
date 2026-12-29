"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { ApprovalBox } from "@/components/approval-box";
import { DemoTag, Load, Meta, PageHead, Panel } from "@/components/bits";
import { Doc, DocDiff } from "@/components/markdown";
import { api } from "@/lib/api";
import { CODE_STAGES, gateName } from "@/lib/stages";
import type { GateDetail } from "@/lib/types";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["gate", id], queryFn: () => api<GateDetail>(`/gates/${id}`), refetchInterval: 3_000 });
  return <Load q={q}>{(d) => <Review key={d.id} latest={d} />}</Load>;
}

function Review({ latest }: { latest: GateDetail }) {
  // ค้างฉบับที่กำลังอ่านไว้ ไม่สลับเอกสารใต้ตาคนอ่าน และ Approve ใช้ได้กับฉบับที่อ่านเท่านั้น
  const [read, setRead] = useState(latest);
  const [path, setPath] = useState((latest.docs.find((d) => d.previous) ?? latest.docs[0])?.path);
  const [plain, setPlain] = useState(false);
  const outdated = read.digest !== latest.digest;
  const doc = read.docs.find((d) => d.path === path) ?? read.docs[0];
  const changed = doc?.previous !== null && doc?.previous !== undefined;
  return (
    <>
      <PageHead back={{ href: "/inbox", label: "รออนุมัติ" }} title={<>{gateName(latest)} {latest.demo && <DemoTag />}</>}
        sub={<Meta><Link className="text-foreground underline underline-offset-3" href={`/works/${latest.workId}`}>{latest.work}</Link>{latest.owner && <span>เจ้าของงาน {latest.owner}</span>}{latest.round > 1 && <span>แก้มาแล้ว {latest.round - 1} รอบ</span>}</Meta>} />
      <div className="grid items-start gap-5 lg:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[180px_minmax(0,1fr)_240px]">
        <nav aria-label="เอกสารในขั้นนี้">
          <h2 className="sr-only">เอกสาร</h2>
          <ul className="grid gap-1">{read.docs.map((d) => (
            <li key={d.path}><button type="button" onClick={() => { setPath(d.path); setPlain(false); }} aria-current={d === doc} className={cn("min-h-11 w-full rounded-md px-3 py-2 text-left wrap-anywhere hover:bg-muted", d === doc && "bg-secondary! font-medium")}>
              {d.name}{read.hasPrevious && <span className="block text-sm font-normal text-muted-foreground">{d.previous === null ? "เหมือนเดิม" : d.previous === "" ? "ใหม่" : "มีการแก้"}</span>}
            </button></li>
          ))}</ul>
        </nav>
        <Panel className="rounded-md border px-5 py-6 md:px-8 md:py-7">
          {latest.context && <details className="mb-6 border-y"><summary className="min-h-11 cursor-pointer py-2.5">ข้อความจาก agent ตอนที่ถาม</summary><div className="pb-5"><Doc text={latest.context} /></div></details>}
          {latest.kind !== "plan" && CODE_STAGES.has(latest.stage) && <p className="mb-6 text-wait">ที่นี่มีแค่เอกสารสรุป ดูโค้ดใน merge request ก่อนอนุมัติ</p>}
          {!doc && <p className="text-muted-foreground">ขั้นนี้ไม่มีเอกสารให้อ่าน ถามเจ้าของงานก่อนอนุมัติ</p>}
          {changed && doc.previous && <button type="button" className="mb-4 min-h-11 text-[15px] text-muted-foreground underline underline-offset-3" onClick={() => setPlain(!plain)}>{plain ? "แสดงส่วนที่เปลี่ยน" : "ซ่อนส่วนที่เปลี่ยน"}</button>}
          {doc && (changed && doc.previous && !plain ? <DocDiff before={doc.previous} after={doc.text} /> : <Doc text={doc.text} />)}
        </Panel>
        <ApprovalBox gate={latest} digest={read.digest} version={read.version} outdated={outdated} onRefresh={() => { setRead(latest); setPlain(false); }} />
      </div>
    </>
  );
}
