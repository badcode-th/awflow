import Link from "next/link";
import { DemoTag, Pill, Two } from "@/components/bits";
import { fmtAt, waited } from "@/lib/format";
import { questionLabel, questionName, toAnswer } from "@/lib/questions";
import { join, stageName } from "@/lib/stages";
import type { QuestionItem } from "@/lib/types";

export function QuestionList({ items }: { items: QuestionItem[] }) {
  return (
    <ul className="divide-y border-y">{items.map((q) => (
      <li key={q.id} className="relative grid items-center gap-x-6 gap-y-1 py-3.5 hover:bg-muted md:grid-cols-[2fr_1fr_1.2fr]">
        <Two top={<><Link href={`/questions/${q.id}`} className="after:absolute after:inset-0">{questionName(q.type)}</Link>{q.count > 1 && <span className="font-normal text-muted-foreground"> {q.count} ข้อ</span>}</>}
          sub={<>{q.stage && `${join("ขั้น", stageName(q.stage))} `}{q.work}, {q.project} {q.demo && <DemoTag />}</>} />
        <span title={fmtAt(q.askedAt)}>รอมา {waited(q.askedAt)}</span>
        <div>{toAnswer(q) ? <span className="font-medium underline underline-offset-3">อ่านและตอบ</span> : <Pill {...questionLabel(q)} />}</div>
      </li>
    ))}</ul>
  );
}
