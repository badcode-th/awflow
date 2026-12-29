import Link from "next/link";
import { DemoTag, Pill, Two } from "@/components/bits";
import { fmtAt, waited } from "@/lib/format";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { GateItem } from "@/lib/types";

/** ทั้งแถวกดได้ แต่ละแถวตอบว่าต้องตรวจอะไร ของงานไหน และรอมานานแค่ไหน */
export function GateList({ items }: { items: GateItem[] }) {
  return (
    <ul className="divide-y border-y">{items.map((g) => (
      <li key={g.id} className="relative grid items-center gap-x-6 gap-y-1 py-3.5 hover:bg-muted md:grid-cols-[2fr_1fr_1.2fr]">
        <Two top={<><Link href={`/gates/${g.id}`} className="after:absolute after:inset-0">{stageName(g.stage)}</Link>{g.version > 1 && <span className="font-normal text-muted-foreground"> ฉบับ {g.version}</span>}</>}
          sub={<>{g.work}, {g.project} {g.demo && <DemoTag />}</>} />
        <span title={fmtAt(g.openedAt)}>รอมา {waited(g.openedAt)}</span>
        <div>{g.mine ? <span className="font-medium underline underline-offset-3">อ่านและตัดสินใจ</span> : <Pill {...gateLabel(g)} />}</div>
      </li>
    ))}</ul>
  );
}
