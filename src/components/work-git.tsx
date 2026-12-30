import { Commits } from "@/components/commits";
import { Head } from "@/components/bits";
import { Paged } from "@/components/paged";
import { Out } from "@/components/repos";
import { fmtAt } from "@/lib/format";
import { requestName, webName } from "@/lib/git-links";
import type { WorkDetail, WorkPush } from "@/lib/types";
import { t } from "@/lib/i18n";

const from = (p: WorkPush) => p.source === "chat" ? t("agent push จากแชต", "Pushed by the agent in its chat") : p.source === "aidlc" ? t("push ตามบันทึกของ AI-DLC", "Pushed, as AI-DLC recorded") : t("พบ commit ของงานบน branch นี้", "This work's commits are on this branch");

/** งานที่ push แล้ว พร้อมลิงก์ไป GitHub หรือ GitLab */
export function WorkGit({ w }: { w: WorkDetail }) {
  const { pushes, requests } = w;
  if (!pushes) return <Note title={t("ยังไม่มีข้อมูล Git ของงานนี้", "No Git information for this work yet")}>{t("ตัวเชื่อมเป็นรุ่นเก่า หรือเปิดด้วย --no-commits", "The connector is an older version, or was started with --no-commits")}</Note>;
  if (!pushes.length && !requests.length) return <Note title={t("ยังไม่พบงานที่ push", "Nothing pushed yet")}>{t("จะแสดงเมื่อ agent push จากแชต หรือ commit ของ Unit ขึ้นไปอยู่บน GitHub หรือ GitLab", "Shown when the agent pushes from its chat, or a Unit's commits reach GitHub or GitLab")}</Note>;
  return (
    <div className="grid max-w-3xl gap-8">
      {requests.length > 0 && <section><Head title={t("Merge request และ pull request", "Merge requests and pull requests")} />
        <Paged items={requests} size={10}>{(rows) => <ul className="divide-y border-b">{rows.map((r) => <li key={`${r.repo}${r.number}`} className="py-2.5"><p className="flex flex-wrap gap-x-4"><span className="font-medium"><Out href={r.url}>{requestName(r.host, r.number)}</Out></span><span>{r.repo}</span><span className={r.merged ? "text-ok" : "text-muted-foreground"}>{r.merged ? t("merge แล้ว", "Merged") : t("ยังไม่เห็นว่า merge", "Not seen as merged")}</span></p>
          {r.branch && <p className="text-[15px] wrap-anywhere text-muted-foreground">branch {r.branch}</p>}</li>)}</ul>}</Paged></section>}
      {pushes.length > 0 && <section><Head title={t("Branch ที่ push แล้ว", "Pushed branches")} />
        <Paged items={pushes} size={10}>{(rows) => <ul className="divide-y border-b">{rows.map((p) => <li key={`${p.repo} ${p.branch}`} className="grid gap-1 py-3">
          <p className="flex flex-wrap gap-x-4"><span className="font-medium"><Out href={p.url}>{p.branch}</Out></span><Out href={p.repoUrl}>{p.repoUrl ? webName(p.repoUrl) : p.repo}</Out>{p.merged && <span className="text-ok">{t("merge แล้ว", "Merged")}</span>}</p>
          <p className="flex flex-wrap gap-x-5 text-[15px] text-muted-foreground"><span>{from(p)}</span>{p.at && <span>{fmtAt(p.at)}</span>}{p.findUrl && !p.merged && !requests.some((r) => r.repo === p.repo && r.branch === p.branch) && <Out href={p.findUrl}>{p.host === "github" ? t("ค้นหา pull request ของ branch นี้", "Find this branch's pull request") : t("ค้นหา merge request ของ branch นี้", "Find this branch's merge request")}</Out>}</p>
          {p.commits.length > 0 && <Commits items={p.commits} />}</li>)}</ul>}</Paged></section>}
      <p className="text-[15px] text-muted-foreground">{t("อ่านจาก Git และแชตบนเครื่อง ณ ครั้งล่าสุดที่ push หรือ fetch จึงไม่รู้ว่า MR หรือ PR ถูกปิดหรือมีความเห็นใหม่ ให้เปิดลิงก์ดู", "Read from Git and the chat on the machine, as of its last push or fetch. Closed requests and new comments are not known here, so open the link to check")}</p>
    </div>
  );
}
const Note = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="max-w-prose py-2"><p className="font-medium">{title}</p><p className="text-muted-foreground">{children}</p></div>;
