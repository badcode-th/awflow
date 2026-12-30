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
  return (
    <>
      <PageHead back={{ href: "/inbox", label: t("รออนุมัติ", "Approvals") }} title={<>{gateName(latest)} {latest.demo && <DemoTag />}</>}
        sub={<Meta><Link className="text-foreground underline underline-offset-3" href={`/works/${latest.workId}`}>{latest.work}</Link>{latest.owner && <span>{t("เจ้าของงาน", "Owner")}{" "}{latest.owner}</span>}{latest.round > 1 && <span>{t("แก้มาแล้ว", "Revised")}{" "}{latest.round - 1}{" "}{t("รอบ", latest.round === 2 ? "time" : "times")}</span>}</Meta>} />
      <div className="grid items-start gap-5 lg:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[180px_minmax(0,1fr)_240px]">
        <nav aria-label={t("เอกสารในขั้นนี้", "Documents in this stage")}>
          <h2 className="sr-only">{t("เอกสาร", "Documents")}</h2>
          <ul className="grid gap-1">{read.docs.map((d) => (
            <li key={d.path}><button type="button" onClick={() => { setPath(d.path); setPlain(false); }} aria-current={d === doc} className={cn("min-h-11 w-full rounded-md px-3 py-2 text-left wrap-anywhere hover:bg-muted", d === doc && "bg-secondary! font-medium")}>
              {d.name}{count(d) > 0 && <span className="block text-sm font-normal">{count(d)}{" "}{t("ความเห็น", count(d) === 1 ? "comment" : "comments")}</span>}{read.hasPrevious && <span className="block text-sm font-normal text-muted-foreground">{d.previous === null ? t("เหมือนเดิม", "Unchanged") : d.previous === "" ? t("ใหม่", "New") : t("มีการแก้", "Changed")}</span>}
            </button></li>
          ))}</ul>
        </nav>
        <Panel className="rounded-md border px-5 py-6 md:px-8 md:py-7">
          <ReadinessCard gate={latest} reviews={reviews} />
          {latest.context && <details className="mb-6 border-y"><summary className="min-h-11 cursor-pointer py-2.5">{t("ข้อความจาก agent ตอนที่ถาม", "What the agent said when it asked")}</summary><div className="pb-5"><Doc text={latest.context} /></div></details>}
          {latest.kind !== "plan" && CODE_STAGES.has(latest.stage) && <p className="mb-6 text-wait">{t("ที่นี่มีแค่เอกสารสรุป ดูโค้ดใน merge request ก่อนอนุมัติ", "Only the summary is here. Read the code in the merge request before you approve")}</p>}
          <Images project={latest.projectId} images={latest.images} />
          {reviews.length > 0 && <div id="ai-review" className="scroll-mt-6">{reviews.map((r) => <AiReview key={r.path} review={r} unit={reviews.length > 1 ? r.unit : null} />)}</div>}
          {!doc && <p className="text-muted-foreground">{t("ขั้นนี้ไม่มีเอกสารให้อ่าน ถามเจ้าของงานก่อนอนุมัติ", "This stage has no documents. Ask the owner before you approve")}</p>}
          {changed && doc.previous && <button type="button" className="mb-4 min-h-11 text-[15px] text-muted-foreground underline underline-offset-3" onClick={() => setPlain(!plain)}>{plain ? t("แสดงส่วนที่เปลี่ยน", "Show changes") : t("ดูฉบับเต็มและใส่ความเห็น", "Show full text and comment")}</button>}
          {doc && (changed && doc.previous && !plain ? <DocDiff before={doc.previous} after={doc.text} /> : <CommentedDoc key={doc.path + doc.sha} gate={latest.id} doc={doc} comments={latest.comments} open={!latest.closedAt} />)}
        </Panel>
        <ApprovalBox gate={latest} digest={read.digest} version={read.version} outdated={outdated} onRefresh={() => { setRead(latest); setPlain(false); }} />
      </div>
    </>
  );
}
