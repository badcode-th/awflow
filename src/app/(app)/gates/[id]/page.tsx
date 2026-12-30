"use client";
import Link from "next/link";
import { use, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import { AiReview } from "@/components/ai-review";
import { ApprovalBox } from "@/components/approval-box";
import { DemoTag, Load, Meta, PageHead, Panel } from "@/components/bits";
import { CommentedDoc } from "@/components/commented-doc";
import { Images } from "@/components/images";
import { Doc, DocDiff } from "@/components/markdown";
import { ReadinessCard } from "@/components/readiness";
import { api } from "@/lib/api";
import { latestReviews } from "@/lib/review";
import { CODE_STAGES, gateName } from "@/lib/stages";
import type { GateDetail } from "@/lib/types";
import { t } from "@/lib/i18n";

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
  const reviews = latestReviews(read.docs);
  const outdated = read.digest !== latest.digest;
  const doc = read.docs.find((d) => d.path === path) ?? read.docs[0];
  const count = (d: GateDetail["docs"][number]) => latest.comments.filter((c) => c.path === d.path && c.sha === d.sha).length;
  const changed = doc?.previous !== null && doc?.previous !== undefined;
  // ชื่อที่คนอ่านเข้าใจ ใช้หัวข้อแรกของเอกสาร ไม่มีจึงใช้ชื่อไฟล์
  const title = (d: GateDetail["docs"][number]) => /^#\s+(.+)$/m.exec(d.text)?.[1].replace(`: ${read.work}`, "").trim() || d.name.replace(/\.md$/, "");
  const state = (d: GateDetail["docs"][number]) => (d.previous === null ? t("เหมือนเดิม", "Unchanged") : d.previous === "" ? t("ใหม่", "New") : t("มีการแก้", "Changed"));
  const moved = read.hasPrevious ? read.docs.filter((d) => d.previous !== null) : [];
  return (
    <>
      <PageHead back={{ href: "/", label: t("งานของฉัน", "My work") }} title={<>{gateName(latest)} {latest.demo && <DemoTag />}</>}
        sub={<Meta><Link className="text-foreground underline underline-offset-3" href={`/works/${latest.workId}`}>{latest.work}</Link>{latest.owner && <span>{t("เจ้าของงาน", "Owner")}{" "}{latest.owner}</span>}{latest.round > 1 && <span>{t("แก้มาแล้ว", "Revised")}{" "}{latest.round - 1}{" "}{t("รอบ", latest.round === 2 ? "time" : "times")}</span>}</Meta>} />
      <div className="grid items-start gap-5 lg:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[180px_minmax(0,1fr)_240px]">
        {read.docs.length > 1 && <label className="grid gap-1 lg:hidden"><span className="text-[15px] text-muted-foreground">{t("เอกสาร", "Document")}</span>
          <select className="h-11 w-full min-w-0 rounded-md border bg-background px-2 text-base" value={doc?.path} onChange={(e) => { setPath(e.target.value); setPlain(false); }}>{read.docs.map((d) => <option key={d.path} value={d.path}>{title(d)}{read.hasPrevious ? ` (${state(d)})` : ""}</option>)}</select></label>}
        <nav aria-label={t("เอกสารในขั้นนี้", "Documents in this stage")} className="hidden lg:block">
          <h2 className="sr-only">{t("เอกสาร", "Documents")}</h2>
          <ul className="grid gap-1">{read.docs.map((d) => (
            <li key={d.path}><button type="button" onClick={() => { setPath(d.path); setPlain(false); }} aria-current={d === doc} className={cn("min-h-11 w-full rounded-md px-3 py-2 text-left wrap-anywhere hover:bg-muted", d === doc && "bg-secondary! font-medium")}>
              {title(d)}{count(d) > 0 && <span className="block text-sm font-normal">{count(d)}{" "}{t("ความเห็น", count(d) === 1 ? "comment" : "comments")}</span>}{read.hasPrevious && <span className="block text-sm font-normal text-muted-foreground">{state(d)}</span>}
            </button></li>
          ))}</ul>
        </nav>
        <Panel className="rounded-md border px-5 py-6 md:px-8 md:py-7">
          <p className="mb-4 font-medium">{t(`กำลังตัดสินขั้น ${gateName(latest)} ของ ${latest.work} มีเอกสาร ${read.docs.length} ฉบับ`, `You are deciding ${gateName(latest)} for ${latest.work}. Documents: ${read.docs.length}`)}
            {moved.length > 0 && <span className="block font-normal text-muted-foreground">{t("เปลี่ยนจากรอบก่อน: ", "Changed since last time: ")}{moved.map(title).join(", ")}</span>}</p>
          {latest.canDecide && <p className="mb-6 text-[15px] text-muted-foreground">{t("เอกสารเขียนโดย AI ตรวจข้อเท็จจริงก่อนตัดสิน ถ้าอนุมัติครบทุกบทบาท agent จะทำขั้นถัดไป ถ้าขอแก้ไข agent จะแก้ตามที่คุณเขียน", "AI wrote these documents, so check the facts. Once every role approves, the agent moves to the next step. If you request changes, it revises using your note")}</p>}
          <ReadinessCard gate={latest} reviews={reviews} />
          {latest.context && <details className="mb-6 border-y"><summary className="min-h-11 cursor-pointer py-2.5">{t("ข้อความจาก agent ตอนที่ถาม", "What the agent said when it asked")}</summary><div className="pb-5"><Doc text={latest.context} /></div></details>}
          {latest.kind !== "plan" && CODE_STAGES.has(latest.stage) && <p className="mb-6 text-wait">{t("ที่นี่มีแค่เอกสารสรุป ดูโค้ดใน merge request ก่อนอนุมัติ", "Only the summary is here. Read the code in the merge request before you approve")}</p>}
          <Images project={latest.projectId} images={latest.images} />
          {reviews.length > 0 && <div id="ai-review" className="scroll-mt-6">{reviews.map((r) => <AiReview key={r.path} review={r} unit={reviews.length > 1 ? r.unit : null} />)}</div>}
          {!doc && <p className="text-muted-foreground">{t("ขั้นนี้ไม่มีเอกสารให้อ่าน ถามเจ้าของงานก่อนอนุมัติ", "This stage has no documents. Ask the owner before you approve")}</p>}
          {changed && doc.previous && <button type="button" className="mb-4 min-h-11 text-[15px] text-muted-foreground underline underline-offset-3" onClick={() => setPlain(!plain)}>{plain ? t("แสดงส่วนที่เปลี่ยน", "Show changes") : t("ดูฉบับเต็มและใส่ความเห็น", "Show full text and comment")}</button>}
          {doc && (changed && doc.previous && !plain ? <DocDiff before={doc.previous} after={doc.text} /> : <CommentedDoc key={doc.path + doc.sha} gate={latest.id} doc={doc} comments={latest.comments} open={!latest.closedAt && latest.canComment} />)}
        </Panel>
        <ApprovalBox gate={latest} digest={read.digest} version={read.version} outdated={outdated} onRefresh={() => { setRead(latest); setPlain(false); }} />
      </div>
    </>
  );
}
