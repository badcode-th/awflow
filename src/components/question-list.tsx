import Link from "next/link";
import { DemoTag, Pill, ROW, Two } from "@/components/bits";
import { fmtAt, waited } from "@/lib/format";
import { questionLabel, questionName, toAnswer } from "@/lib/questions";
import { join, stageName } from "@/lib/stages";
import type { QuestionItem } from "@/lib/types";
import { t } from "@/lib/i18n";

export function QuestionList({ items }: { items: QuestionItem[] }) {
  return (
    <ul className="divide-y border-y">{items.map((q) => <QuestionRow key={q.id} q={q} />)}</ul>
  );
}

export function QuestionRow({ q }: { q: QuestionItem }) {
  return (
      <li className={ROW}>
        <Two top={<><Link href={`/questions/${q.id}`} className="after:absolute after:inset-0">{questionName(q.type)}</Link>{q.count > 1 && <span className="font-normal text-muted-foreground"> {q.count}{" "}{t("ข้อ", "questions")}</span>}</>}
          sub={<>{q.stage && `${join(t("ขั้น", "Stage"), stageName(q.stage))} `}{q.work}, {q.project} {q.demo && <DemoTag />}</>} />
        <span title={fmtAt(q.askedAt)}>{t("รอมา", "Waiting")}{" "}{waited(q.askedAt)}</span>
        <div>{toAnswer(q) ? <span className="font-medium underline underline-offset-3">{t("อ่านและตอบ", "Read and answer")}</span> : <Pill {...questionLabel(q)} />}</div>
      </li>
  );
}
