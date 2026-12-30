import Link from "next/link";
import { readinessLevel } from "@/lib/readiness";
import type { Review } from "@/lib/review";
import { stageName } from "@/lib/stages";
import type { GateDetail } from "@/lib/types";
import { docHref } from "@/lib/work-docs";
import { t } from "@/lib/i18n";

const TITLES = { ready: t("พร้อมส่งต่อ", "Ready to hand over"), look: t("ควรดูก่อนอนุมัติ", "Look at this before you approve"), not: t("ยังไม่พร้อมส่งต่อ", "Not ready to hand over") };
const link = "underline underline-offset-3";
const MAX = 5;

/** สิ่งที่คนกดควรรู้ก่อนอ่านเอกสาร ทุกข้อบอกที่มาและลิงก์ไปดูได้ */
export function ReadinessCard({ gate: g, reviews }: { gate: GateDetail; reviews: Review[] }) {
  const r = g.readiness;
  if (!r) return null;
  const level = readinessLevel(r, reviews), remarks = reviews.reduce((n, x) => n + x.findings.filter((f) => f.open).length, 0), failed = reviews.some((x) => !x.ready);
  const passed = [!r.questions.length && t("ไม่มีคำถามค้าง", "no open questions"), reviews.length > 0 && !failed && !remarks && t("AI ผู้ตรวจให้ผ่าน", "the AI reviewer passed it"), r.gaps?.length === 0 && t("ครอบคลุมข้อกำหนดครบ", "all requirements covered"), r.approved > 0 && !r.changed.length && t("เอกสารขั้นก่อนหน้าตรงกับที่อนุมัติ", "earlier documents match what was approved")].filter(Boolean);
  const missing = [!reviews.length && t("ผลตรวจของ AI", "AI review"), r.gaps === null && t("ข้อกำหนด", "requirements"), !r.approved && t("เอกสารขั้นก่อนหน้า", "earlier documents")].filter(Boolean);
  // เขียวเฉพาะตอนตรวจได้ครบ ถ้าบางข้อไม่มีข้อมูลต้องไม่บอกว่าพร้อม
  const partial = level === "ready" && missing.length > 0;
  return (
    <section aria-label={t("พร้อมส่งต่อหรือยัง", "Ready to hand over?")} className="mb-6 grid gap-3 border-y py-3">
      <h2 className="font-semibold"><span className={partial ? "" : level === "ready" ? "text-ok" : "rounded-sm bg-wait-bg px-1.5 text-wait"}>{partial ? t("ไม่พบปัญหา แต่ตรวจได้ไม่ครบ", "No problems found, but not everything could be checked") : TITLES[level]}</span></h2>
      {level !== "ready" && <ul className="grid gap-3 wrap-anywhere">
        {r.questions.length > 0 && <Item title={t(`คำถามของ agent ยังไม่จบ ${r.questions.length} เรื่อง`, `Questions from the agent still open: ${r.questions.length}`)} rows={r.questions.map((q) => <Link key={q.id} href={`/questions/${q.id}`} className={link}>{q.title}</Link>)} />}
        {(failed || remarks > 0) && <li><a href="#ai-review" className={link}>{failed ? t("AI ผู้ตรวจยังไม่ให้ผ่าน", "The AI reviewer did not pass it") : t(`AI ผู้ตรวจให้ผ่าน แต่มีข้อสังเกตที่ยังไม่แก้ ${remarks} ข้อ`, `The AI reviewer passed it, with open remarks: ${remarks}`)}</a></li>}
        {!!r.gaps?.length && <Item title={<Link href={`/works/${g.workId}?tab=trace`} className={link}>{t(`ขั้นนี้ยังไม่ครอบคลุมข้อกำหนด ${r.gaps.length} ข้อ`, `Requirements this stage does not cover yet: ${r.gaps.length}`)}</Link>} rows={r.gaps.map((x) => <span key={x.id}>{x.id} {x.title}</span>)} />}
        {r.changed.length > 0 && <Item title={t(`เอกสารขั้นก่อนหน้าไม่ตรงกับฉบับที่อนุมัติ ${r.changed.length} ไฟล์`, `Earlier documents that differ from the approved version: ${r.changed.length}`)} rows={r.changed.map((d) => <span key={d.path}>
          {stageName(d.stage)} {d.removed ? <>{d.name} {t("ถูกลบหรือย้าย", "was deleted or moved")}</> : <Link href={docHref(g.workId, d.path)} className={link}>{d.name}</Link>} <Link href={`/gates/${d.gateId}`} className={link}>{t("ฉบับที่อนุมัติ", "Approved version")}</Link></span>)} />}
      </ul>}
      {passed.length > 0 && <p className="text-[15px] text-muted-foreground">{t("ตรวจแล้ว", "Checked:")} {passed.join(", ")}</p>}
      {missing.length > 0 && <p className="text-[15px] text-muted-foreground">{t("ระบบยังไม่ได้ตรวจเพราะไม่มีข้อมูล อ่านเองก่อนอนุมัติ:", "Not checked, no data. Read these yourself:")} {missing.join(", ")}</p>}
    </section>
  );
}

function Item({ title, rows }: { title: React.ReactNode; rows: React.ReactElement[] }) {
  return <li><p>{title}</p><ul className="text-[15px] text-muted-foreground">{rows.slice(0, MAX).map((x) => <li key={x.key}>{x}</li>)}{rows.length > MAX && <li>{t(`และอีก ${rows.length - MAX}`, `and ${rows.length - MAX} more`)}</li>}</ul></li>;
}
