import { memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { diffArrays } from "diff";
import { cn } from "cn";

/** ตัวเลือกคำถามของ AI-DLC (A. B. C.) อยู่คนละบรรทัด แต่ Markdown จะรวมเป็นย่อหน้าเดียว */
const choices = (s: string) => s.replace(/\n(?=[A-Z]\. )/g, "  \n");

/** react-markdown ไม่แปลง HTML ดิบ เอกสารจึงแทรกสคริปต์ไม่ได้ และไม่โหลดรูปจากที่อื่น */
export const Doc = memo(function Doc({ text }: { text: string }) {
  return <div className="doc"><Markdown remarkPlugins={[remarkGfm]} disallowedElements={["img"]} components={{ a: (p) => <a href={p.href} target="_blank" rel="noreferrer">{p.children}</a> }}>{choices(text)}</Markdown></div>;
});

/** แบ่งตามย่อหน้าโดยไม่ตัดกลางบล็อกโค้ด */
export function blocks(text: string) {
  const out: string[] = [];
  let cur: string[] = [], fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!line.trim() && !fence) { if (cur.length) out.push(cur.join("\n")); cur = []; } else cur.push(line);
  }
  if (cur.length) out.push(cur.join("\n"));
  return out;
}
export function DocDiff({ before, after }: { before: string; after: string }) {
  return (
    <div className="space-y-3">
      {diffArrays(blocks(before), blocks(after)).map((p, i) => (
        <div key={i} className={cn((p.added || p.removed) && "-mx-3 rounded-sm px-3 pt-2 pb-px", p.added && "bg-info-bg", p.removed && "bg-bad-bg [&_*]:line-through")}>
          {(p.added || p.removed) && <p className={cn("mb-1 text-sm font-medium no-underline!", p.added ? "text-info" : "text-bad")} style={{ textDecoration: "none" }}>{p.added ? "เพิ่ม" : "ตัดออก"}</p>}
          <Doc text={p.value.join("\n\n")} />
        </div>
      ))}
    </div>
  );
}
