import { fmtAt } from "@/lib/format";
import type { WorkDetail } from "@/lib/types";
import { Out } from "@/components/repos";
import { t } from "@/lib/i18n";

type Unit = WorkDetail["units"][number];
type Commit = Pick<Unit["commits"][number], "sha" | "subject" | "author" | "at" | "url" | "repo" | "pushed">;

/** commit ที่แตะไฟล์ของ Unit นี้ อ่านจาก git ในเครื่องของเจ้าของงาน */
export function Commits({ items, max = 5 }: { items: Commit[]; max?: number }) {
  return <ul className="grid gap-1 text-[15px]">{items.slice(0, max).map((c) => <li key={c.sha} className="wrap-anywhere"><Out href={c.url}><code className="font-mono text-sm select-all">{c.sha.slice(0, 8)}</code></Out> {c.subject} <span className="text-muted-foreground">{c.author}, {fmtAt(c.at)}{c.pushed === false && t(", ยังไม่ได้ push", ", not pushed yet")}</span></li>)}
    {items.length > max && <li className="text-muted-foreground">{t(`และอีก ${items.length - max} commit`, `and ${items.length - max} more`)}</li>}</ul>;
}
export const Uncommitted = ({ files }: { files: string[] }) => files.length ? <p className="text-[15px] wrap-anywhere text-muted-foreground">{t(`ยังไม่ได้ commit: ${files.join(", ")}`, `Not committed: ${files.join(", ")}`)}</p> : null;

/** commit ล่าสุดของไฟล์ที่ข้อกำหนดนี้ชี้ไป */
export function commitFor(units: Unit[], unit: string | null, target: string | null) {
  const u = units.find((x) => x.name === unit);
  if (!u || !target) return null;
  const hit = (file: string) => file === target || file.endsWith(`/${target}`);
  return { commit: u.commits.find((c) => c.files.some((f) => hit(f) || `${c.repo}/${f}` === target)) ?? null, uncommitted: u.uncommitted.some(hit) };
}
