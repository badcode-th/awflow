"use client";
import { Commits } from "@/components/commits";
import { Head } from "@/components/bits";
import { Paged, UrlFind, useUrl } from "@/components/paged";
import { FIND_FROM, Out } from "@/components/repos";
import { fmtAt } from "@/lib/format";
import { requestName } from "@/lib/git-links";
import { matches } from "@/lib/pick";
import type { WorkDetail } from "@/lib/types";
import { gitRows, type GitRow } from "@/lib/work-git";
import { t } from "@/lib/i18n";

/** งานที่ push แล้ว พร้อมลิงก์ไป GitHub หรือ GitLab ที่ยังไม่ merge มาก่อน */
export function WorkGit({ w }: { w: WorkDetail }) {
  const [url] = useUrl(), find = url.get("q") ?? "";
  if (!w.pushes) return <Note title={t("ยังไม่มีข้อมูล Git ของงานนี้", "No Git information for this work yet")}>{t("ตัวเชื่อมเป็นรุ่นเก่า หรือเปิดด้วย --no-commits", "The connector is an older version, or was started with --no-commits")}</Note>;
  const all = gitRows(w.pushes, w.requests);
  if (!all.length) return <Note title={t("ยังไม่พบงานที่ push", "Nothing pushed yet")}>{t("จะแสดงเมื่อ agent push จากแชต หรือ commit ของ Unit ขึ้นไปอยู่บน GitHub หรือ GitLab", "Shown when the agent pushes from its chat, or a Unit's commits reach GitHub or GitLab")}</Note>;
  const many = all.length >= FIND_FROM, rows = many && find ? all.filter((r) => matches(`${r.repo} ${r.branch ?? ""} ${r.requests.map((x) => requestName(x.host, x.number)).join(" ")}`, find)) : all;
  const open = rows.filter((r) => !r.merged), merged = rows.filter((r) => r.merged);
  return (
    <div className="grid max-w-3xl gap-6">
      {many && <UrlFind label={t("ค้นหา repo, branch หรือเลข MR", "Search by repo, branch or request number")} />}
      {!rows.length && <p className="text-muted-foreground">{t("ไม่พบรายการที่ค้นหา", "Nothing found")}</p>}
      {open.length > 0 && <section><Head title={t(`ยังไม่พบว่า merge ${open.length}`, `Not seen as merged, ${open.length}`)} /><Rows key={find} rows={open} /></section>}
      {merged.length > 0 && <details key={`${find}${open.length > 0}`} open={!open.length || Boolean(find)} className="border-t"><summary className="min-h-11 cursor-pointer py-2.5 font-medium">{t(`อยู่ใน branch หลักแล้ว ${merged.length}`, `In the main branch, ${merged.length}`)}</summary><Rows rows={merged} /></details>}
      <p className="text-[15px] text-muted-foreground">{t("สถานะ ณ ครั้งล่าสุดที่เครื่อง push หรือ fetch", "As of the machine's last push or fetch")}</p>
    </div>
  );
}

const Rows = ({ rows }: { rows: GitRow[] }) => <Paged items={rows}>{(shown) => <ul className="divide-y border-b">{shown.map((r) => <Row key={r.key} r={r} />)}</ul>}</Paged>;

function Row({ r: { repo, branch, push, requests, merged } }: { r: GitRow }) {
  return <li className="py-2.5">
    <div className="flex items-baseline justify-between gap-x-6"><span className="font-medium wrap-anywhere">{repo}</span>
      <span className="flex shrink-0 flex-wrap justify-end gap-x-4">{requests.map((r) => <Out key={r.number} href={r.url}>{requestName(r.host, r.number)}</Out>)}
        {!requests.length && !merged && push?.findUrl && <span className="text-[15px] text-muted-foreground"><Out href={push.findUrl} quiet>{push.host === "github" ? t("ค้นหา PR", "Find PR") : t("ค้นหา MR", "Find MR")}</Out></span>}</span></div>
    <div className="flex flex-wrap items-baseline gap-x-4 text-[15px] text-muted-foreground">
      {branch && <Out href={push?.url ?? null} quiet>{branch}</Out>}{push?.at && <span>{fmtAt(push.at)}</span>}
      {push && push.commits.length > 0 && <details className="open:basis-full"><summary className="cursor-pointer">{t(`${push.commits.length} commit`, `${push.commits.length} ${push.commits.length === 1 ? "commit" : "commits"}`)}</summary><div className="pt-1 pb-1 text-foreground"><Commits items={push.commits} max={20} /></div></details>}
    </div></li>;
}
const Note = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="max-w-prose py-2"><p className="font-medium">{title}</p><p className="text-muted-foreground">{children}</p></div>;
