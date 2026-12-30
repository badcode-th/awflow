import type { Review } from "@/lib/review";
import { t } from "@/lib/i18n";

/** ผลตรวจของ agent ผู้ตรวจ อยู่เหนือเอกสาร คนอ่านจะได้รู้ก่อนว่าควรดูตรงไหน */
export function AiReview({ review: r, unit }: { review: Review; unit?: string | null }) {
  const open = r.findings.filter((f) => f.open), title = r.ready ? t("AI ผู้ตรวจให้ผ่าน", "The AI reviewer passed it") : t("AI ผู้ตรวจยังไม่ให้ผ่าน", "The AI reviewer did not pass it");
  const count = open.length ? t(`ข้อสังเกตที่ยังไม่แก้ ${open.length} ข้อ`, open.length === 1 ? "1 open remark" : `${open.length} open remarks`) : t("ไม่มีข้อสังเกตค้าง", "No open remarks");
  const line = <>{unit && `${unit} `}<span className={r.ready ? "font-medium" : "rounded-sm bg-wait-bg px-1.5 font-medium text-wait"}>{title}</span> <span className="text-muted-foreground">{count}</span></>;
  if (!open.length) return <p className="mb-6 border-y py-2.5">{line}</p>;
  return (
    <details className="mb-6 border-y"><summary className="min-h-11 cursor-pointer py-2.5">{line}</summary>
      <ul className="grid gap-4 pb-4">{open.map((f) => <li key={f.id} className="wrap-anywhere"><p>{f.text}</p>{f.action && <p className="text-muted-foreground">{t("แนะนำ", "Suggested:")} {f.action}</p>}<p className="text-sm text-muted-foreground">{f.severity} {f.where}</p></li>)}</ul>
    </details>
  );
}
