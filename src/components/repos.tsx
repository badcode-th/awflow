"use client";
import Link from "next/link";
import { Head } from "@/components/bits";
import { Paged, UrlFind, useUrl } from "@/components/paged";
import { cn } from "cn";
import { webName } from "@/lib/git-links";
import { matches } from "@/lib/pick";
import type { RepoItem } from "@/lib/types";
import { t } from "@/lib/i18n";

/** ลิงก์ออกนอกเว็บ เปิดแท็บใหม่ ถ้าไม่มีที่อยู่ให้แสดงเป็นตัวหนังสือ */
export function Out({ href, quiet, children }: { href: string | null; quiet?: boolean; children: React.ReactNode }) {
  return href ? <a href={href} target="_blank" rel="noreferrer" className={cn("wrap-anywhere underline underline-offset-3", quiet && "decoration-border hover:decoration-current")}>{children}<span className="sr-only">{t(" เปิดแท็บใหม่", " opens a new tab")}</span></a> : <span className="wrap-anywhere">{children}</span>;
}
/** รายการสั้นกว่านี้กวาดตาดูได้ ไม่ต้องมีช่องค้นหา */
export const FIND_FROM = 9;

const count = (n: number) => t(`${n.toLocaleString()} repo`, `${n.toLocaleString()} ${n === 1 ? "repo" : "repos"}`);
const short = (r: RepoItem) => (r.web ? webName(r.web).split("/").at(-1)! : r.name);
const group = (r: RepoItem) => (r.web ? r.web.replace(/^https?:\/\//, "").split("/").slice(0, -1).join("/") : null);

/** บรรทัดเดียวใต้ชื่อโปรเจกต์ ไม่ไล่ชื่อทุก repo เพราะบางโปรเจกต์มีหลายสิบ */
export function RepoLine({ id, repos }: { id: string; repos: RepoItem[] | null }) {
  if (!repos?.length) return null;
  const docs = repos.filter((r) => r.docs), code = repos.filter((r) => r.code), same = docs.length === 1 && code.length === 1 && docs[0] === code[0];
  const names = (xs: RepoItem[]) => (xs.length === 1 ? short(xs[0]) : count(xs.length));
  return <p className="text-[15px]"><Link href={`/projects/${id}?tab=repos`} className="inline-flex flex-wrap gap-x-4 text-muted-foreground hover:text-foreground hover:underline">
    {same ? <span className="wrap-anywhere">{t("เอกสารและโค้ด", "Documents and code")} {names(docs)}</span> : <>
      {docs.length > 0 && <span className="wrap-anywhere">{t("เอกสาร", "Documents")} {names(docs)}</span>}
      {code.length > 0 && <span className="wrap-anywhere">{t("โค้ด", "Code")} {names(code)}</span>}</>}</Link></p>;
}

const problem = (r: RepoItem) => r.state === "missing" ? t("ยังไม่ได้ clone ลงเครื่อง", "Not cloned yet") : r.state === "no-git" ? t("ยังไม่ใช้ Git", "Not using Git yet") : !r.web ? t("ไม่พบที่อยู่เว็บ", "No web address found") : null;

export function RepoList({ repos }: { repos: RepoItem[] | null }) {
  const [url] = useUrl(), find = url.get("q") ?? "";
  if (!repos?.length) return <div className="max-w-prose py-2"><p className="font-medium">{t("ยังไม่รู้ว่าใช้ repo ไหน", "The repos are not known yet")}</p><p className="text-muted-foreground">{t("จะแสดงเมื่อมีเครื่องที่ใช้ตัวเชื่อมรุ่นล่าสุดเชื่อมต่อ", "They appear once a machine with the latest connector is connected")}</p></div>;
  const both = repos.filter((r) => r.docs && r.code), docs = repos.filter((r) => r.docs && !r.code), code = repos.filter((r) => !r.docs);
  return <div className="grid max-w-3xl gap-8">
    {both.length > 0 && <Group title={t("เอกสารและโค้ดอยู่ด้วยกัน", "Documents and code together")} repos={both} />}
    {docs.length > 0 && <Group title={t("เอกสาร", "Documents")} repos={docs} />}
    {code.length > 0 && <Group title={`${both.length ? t("โค้ดอื่น", "Other code") : t("โค้ด", "Code")} ${count(code.length)}`} repos={code} find={code.length >= FIND_FROM ? find : undefined} />}
  </div>;
}

function Group({ title, repos, find }: { title: string; repos: RepoItem[]; find?: string }) {
  // ทุก repo อยู่กลุ่มเดียวกัน บอกที่หัวข้อครั้งเดียวพอ
  const groups = new Set(repos.map(group).filter((g) => g !== null)), shared = groups.size === 1 ? [...groups][0] : null;
  const names = repos.map(short), shown = find ? repos.filter((r) => matches(`${r.name} ${r.path} ${r.web ?? ""}`, find)) : repos;
  return <section><Head title={title} sub={shared ?? undefined} />
    {find !== undefined && <div className="border-b py-3"><UrlFind label={t("ค้นหา repo", "Search repos")} /></div>}
    {!shown.length ? <p className="py-2.5 text-muted-foreground">{t("ไม่พบ repo ที่ค้นหา", "No repo found")}</p> : <Paged items={shown} param={find === undefined ? undefined : "page"}>{(rows) => <ul className="divide-y border-b">{rows.map((r) => {
      const name = short(r), folder = r.path === "." || r.path.split(/[\\/]/).at(-1) === name ? null : r.path;
      const more = [!shared && group(r), (folder || names.filter((n) => n === name).length > 1) && t(`โฟลเดอร์ ${r.path}`, `Folder ${r.path}`), problem(r)].filter(Boolean);
      return <li key={r.web ?? r.name} className="flex flex-wrap items-baseline justify-between gap-x-6 py-2.5"><Out href={r.web} quiet>{name}</Out>{more.length > 0 && <span className="flex flex-wrap gap-x-4 text-[15px] text-muted-foreground">{more.map((m) => <span key={String(m)} className="wrap-anywhere">{m}</span>)}</span>}</li>;
    })}</ul>}</Paged>}
  </section>;
}
