import { memo, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diffArrays } from "diff";
import { cn } from "cn";
import { blocks } from "@/lib/blocks";
import { t } from "@/lib/i18n";

export { blocks };

/** ตัวเลือกคำถามของ AI-DLC (A. B. C.) อยู่คนละบรรทัด แต่ Markdown จะรวมเป็นย่อหน้าเดียว */
export const choices = (s: string) => s.replace(/\n(?=[A-Z]\. )/g, "  \n");

/** react-markdown ไม่แปลง HTML ดิบ เอกสารจึงแทรกสคริปต์ไม่ได้ และไม่โหลดรูปจากที่อื่น */
export const Doc = memo(function Doc({ text }: { text: string }) {
  return <div className="doc"><Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{ a: (p) => <a href={p.href} target="_blank" rel="noreferrer">{p.children}</a> }}>{choices(text)}</Markdown></div>;
});

/** แสดงเฉพาะส่วนที่เปลี่ยน กับย่อหน้าติดกันพอให้รู้ว่าอยู่ตรงไหน ที่เหลือพับไว้ */
export function DocDiff({ before, after }: { before: string; after: string }) {
  const parts = diffArrays(blocks(before), blocks(after));
  return (
    <div className="space-y-3">
      {parts.map((p, i) => (
        !p.added && !p.removed ? <Same key={i} parts={p.value} first={i === 0} last={i === parts.length - 1} /> : <div key={i} className={cn((p.added || p.removed) && "-mx-3 rounded-sm px-3 pt-2 pb-px", p.added && "bg-info-bg", p.removed && "bg-bad-bg [&_*]:line-through")}>
          {(p.added || p.removed) && <p className={cn("mb-1 text-sm font-medium no-underline!", p.added ? "text-info" : "text-bad")} style={{ textDecoration: "none" }}>{p.added ? t("เพิ่ม", "Added") : t("ตัดออก", "Removed")}</p>}
          <Doc text={p.value.join("\n\n")} />
        </div>
      ))}
    </div>
  );
}

function Same({ parts, first, last }: { parts: string[]; first: boolean; last: boolean }) {
  const [open, setOpen] = useState(false);
  const head = first ? 0 : 1, tail = last ? 0 : 1, hidden = parts.length - head - tail;
  if (open || hidden < 2) return <Doc text={parts.join("\n\n")} />;
  return <>{head > 0 && <Doc text={parts[0]} />}
    <button type="button" onClick={() => setOpen(true)} className="min-h-11 w-full border-y text-left text-[15px] text-muted-foreground hover:bg-muted">{t(`เหมือนเดิม ${hidden} ย่อหน้า กดเพื่อดู`, `${hidden} unchanged paragraphs. Show them`)}</button>
    {tail > 0 && <Doc text={parts.at(-1)!} />}</>;
}
