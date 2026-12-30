import { PHASES } from "@/lib/stages";
import { t } from "@/lib/i18n";

/** รายการขั้นทั้งหมดแบ่งตามช่วงงาน เปิดช่วงแรกไว้ */
export function StageGroups({ children }: { children: (slug: string) => React.ReactNode }) {
  return PHASES.map(([name, slugs], i) => (
    <details key={name} open={i === 0} className="border-b"><summary className="min-h-11 cursor-pointer py-2.5 font-medium">{name} <span className="font-normal text-muted-foreground">{t(`${slugs.length} ขั้น`, `${slugs.length} stages`)}</span></summary><div className="pb-3 pl-4">{slugs.map(children)}</div></details>
  ));
}
