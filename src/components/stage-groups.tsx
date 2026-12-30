import { groupStages, type StageInfo } from "@/lib/stages";
import { t } from "@/lib/i18n";

/** รายการขั้นทั้งหมดแบ่งตามช่วงงาน เปิดช่วงแรกไว้ ขั้นที่ทีมเพิ่มเองต่อท้ายช่วงของมัน */
export function StageGroups({ extra, children }: { extra: StageInfo[]; children: (slug: string, name: string) => React.ReactNode }) {
  return groupStages(extra).map(([name, stages], i) => (
    <details key={name} open={i === 0} className="border-b"><summary className="min-h-11 cursor-pointer py-2.5 font-medium">{name} <span className="font-normal text-muted-foreground">{t(`${stages.length} ขั้น`, `${stages.length} ${stages.length === 1 ? "stage" : "stages"}`)}</span></summary><div className="pb-3 pl-4">{stages.map((s) => children(s.slug, s.name))}</div></details>
  ));
}
