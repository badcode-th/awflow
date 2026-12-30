import type { Readiness } from "./types";
import type { Review } from "./review";

export type Level = "ready" | "look" | "not";

/** ช่วยคนอ่านก่อนกดเท่านั้น ไม่ห้ามกด Approve
 *  ยังไม่พร้อม: มีคำถามค้าง หรือ AI ผู้ตรวจยังไม่ให้ผ่าน ควรดูก่อน: มีข้อที่คนต้องตัดสินเองว่ารับได้ไหม */
export function readinessLevel(r: Readiness, reviews: Review[]): Level {
  if (r.questions.length || reviews.some((x) => !x.ready)) return "not";
  return r.gaps?.length || r.changed.length || reviews.some((x) => x.findings.some((f) => f.open)) ? "look" : "ready";
}

type Trace = { id: string; title: string | null; links: { stage: string; unit: string | null; status: string }[] }[];
/** ข้อกำหนดที่ขั้นนี้บันทึกเองว่ายังไม่ครอบคลุม null คือขั้นนี้ไม่ได้บันทึกไว้ ขั้นอื่นมีตารางของตัวเองจึงไม่นับรวม */
export function stageGaps(trace: Trace, stage: string, unit: string | null): Readiness["gaps"] {
  const here = (r: Trace[number]) => r.links.filter((l) => l.stage === stage && (!unit || !l.unit || l.unit === unit));
  if (!trace.some((r) => here(r).length)) return null;
  return trace.filter((r) => here(r).some((l) => l.status.toUpperCase() === "GAP")).map(({ id, title }) => ({ id, title }));
}

type Ref = { path: string; name: string; sha: string };
/** เอกสารของขั้นก่อนหน้าที่ตอนนี้ไม่ใช่ฉบับที่อนุมัติ ไม่นับไฟล์คำถามและผลตรวจ เพราะไม่ใช่เนื้อหาที่ขั้นต่อไปใช้ */
export function changedSince(approved: { id: string; stage: string; docs: Ref[] }[], now: Ref[], order: string[], stage: string): Readiness["changed"] {
  const current = new Map(now.map((d) => [d.path, d.sha])), at = order.indexOf(stage);
  const before = approved.filter((g) => g.stage !== stage && (at < 0 || order.indexOf(g.stage) < at));
  return before.flatMap((g) => g.docs.filter((d) => !/-questions\.md$|\/reviews\//.test(d.path) && current.get(d.path) !== d.sha)
    .map((d) => ({ path: d.path, name: d.name, stage: g.stage, gateId: g.id, removed: !current.has(d.path) })));
}
