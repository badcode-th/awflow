import { toAnswer } from "@/lib/questions";
import type { GateItem, QuestionItem } from "@/lib/types";

export type Waiting = { id: string; href: string; mine: boolean; since: string } & ({ gate: GateItem; question?: never } | { gate?: never; question: QuestionItem });

/** เอกสารและคำถามรวมเป็นรายการเดียว เรียงจากเรื่องที่รอนานสุด */
export function waitingItems(gates: GateItem[], questions: QuestionItem[]): Waiting[] {
  return [
    ...gates.map((g): Waiting => ({ id: g.id, href: `/gates/${g.id}`, mine: g.mine, since: g.openedAt ?? "", gate: g })),
    ...questions.map((q): Waiting => ({ id: q.id, href: `/questions/${q.id}`, mine: toAnswer(q), since: q.askedAt ?? "", question: q })),
  ].sort((a, b) => (Date.parse(a.since) || 0) - (Date.parse(b.since) || 0));
}
