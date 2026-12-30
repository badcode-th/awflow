import Link from "next/link";
import { Bar, Pill, ROW, Two } from "@/components/bits";
import { fmtAt } from "@/lib/format";
import { workLabel } from "@/lib/status";
import type { WorkItem } from "@/lib/types";
import { t } from "@/lib/i18n";

export function WorkRows({ works }: { works: WorkItem[] }) {
  return (
    <ul className="mt-1 divide-y border-y">{works.map((w) => (
      <li key={w.id} className={ROW}>
        <Two top={<Link href={`/works/${w.id}`} className="after:absolute after:inset-0">{w.label}</Link>} sub={t(`${w.owner ? `${w.owner}, ` : ""}ล่าสุด ${fmtAt(w.lastActivity)}`, `${w.owner ? `${w.owner}, ` : ""}last update ${fmtAt(w.lastActivity)}`)} />
        <Bar done={w.completed} total={w.planned} />
        <div><Pill {...workLabel(w)} /></div>
      </li>
    ))}</ul>
  );
}
