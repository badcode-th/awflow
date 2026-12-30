import { Paged } from "@/components/paged";
import { webName } from "@/lib/git-links";
import type { RepoItem } from "@/lib/types";
import { t } from "@/lib/i18n";

/** ลิงก์ออกนอกเว็บ เปิดแท็บใหม่ ถ้าไม่มีที่อยู่ให้แสดงเป็นตัวหนังสือ */
export function Out({ href, children }: { href: string | null; children: React.ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noreferrer" className="wrap-anywhere underline underline-offset-3">{children}<span className="sr-only">{t(" เปิดแท็บใหม่", " opens a new tab")}</span></a> : <span className="wrap-anywhere">{children}</span>;
}
const Name = ({ r }: { r: RepoItem }) => <Out href={r.web}>{r.web ? webName(r.web) : r.name}</Out>;
const FEW = 3;

/** บรรทัดเดียวใต้ชื่อโปรเจกต์: เอกสารอยู่ไหน โค้ดอยู่ไหน กี่ repo */
export function RepoLine({ repos }: { repos: RepoItem[] | null }) {
  if (!repos?.length) return null;
  const docs = repos.filter((r) => r.docs), code = repos.filter((r) => r.code), same = docs.length === 1 && code.length === 1 && docs[0] === code[0];
  const names = (xs: RepoItem[]) => <>{xs.slice(0, FEW).map((r, i) => <span key={r.name}>{i > 0 && ", "}<Name r={r} /></span>)}{xs.length > FEW && t(` และอีก ${xs.length - FEW}`, ` and ${xs.length - FEW} more`)}</>;
  return <p className="flex flex-wrap gap-x-5 text-[15px] text-muted-foreground">{same ? <span>{t("เอกสารและโค้ดอยู่ repo เดียวกัน", "Documents and code share one repo")}{" "}{names(docs)}</span> : <>
    {docs.length > 0 && <span>{t("เอกสาร", "Documents")}{" "}{names(docs)}</span>}
    {code.length > 0 && <span>{t(`โค้ด ${code.length} repo`, `Code, ${code.length} ${code.length === 1 ? "repo" : "repos"}`)}{" "}{names(code)}</span>}</>}</p>;
}

const kind = (r: RepoItem) => (r.docs && r.code ? t("เอกสารและโค้ด", "Documents and code") : r.docs ? t("เอกสาร", "Documents") : t("โค้ด", "Code"));
const note = (r: RepoItem) => r.state === "missing" ? t("ยังไม่ได้ clone ลงเครื่องที่เชื่อมอยู่", "Not cloned on a connected machine yet") : r.state === "no-git" ? t("โฟลเดอร์นี้ยังไม่ใช้ Git", "This folder does not use Git yet") : !r.web ? t("ไม่พบที่อยู่เว็บของ repo บนเครื่อง", "No web address found on the machine") : !r.host ? t("ไม่รู้ว่าเป็น GitHub หรือ GitLab จึงเปิดได้แค่หน้า repo", "Not known to be GitHub or GitLab, so only the repo page can be opened") : null;

export function RepoList({ repos }: { repos: RepoItem[] | null }) {
  if (!repos?.length) return <div className="max-w-prose py-2"><p className="font-medium">{t("ยังไม่รู้ว่าใช้ repo ไหน", "The repos are not known yet")}</p><p className="text-muted-foreground">{t("จะแสดงเมื่อมีเครื่องที่ใช้ตัวเชื่อมรุ่นล่าสุดเชื่อมต่อ", "They appear once a machine with the latest connector is connected")}</p></div>;
  return <Paged items={repos} param="page">{(rows) => <ul className="max-w-3xl divide-y border-y">{rows.map((r) => <li key={r.web ?? r.name} className="py-3">
    <p className="flex flex-wrap gap-x-4"><span className="font-medium"><Name r={r} /></span><span>{kind(r)}</span></p>
    <p className="flex flex-wrap gap-x-5 text-[15px] text-muted-foreground"><span className="wrap-anywhere">{r.path === "." ? t("โฟลเดอร์โปรเจกต์", "The project folder") : <>{t("โฟลเดอร์", "Folder")}{" "}{r.path}</>}</span>{r.branch && <span className="wrap-anywhere">branch {r.branch}</span>}{r.web && <span className="wrap-anywhere">{new URL(r.web).host}</span>}</p>
    {note(r) && <p className="text-[15px] text-muted-foreground">{note(r)}</p>}</li>)}</ul>}</Paged>;
}
