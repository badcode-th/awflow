/** ลิงก์ไป GitHub หรือ GitLab รวม GitLab ที่ติดตั้งเอง web คือหน้าแรกของ repo */
export interface RepoWeb { web: string | null; host: "github" | "gitlab" | null }

const path = (branch: string) => branch.split("/").map(encodeURIComponent).join("/");
const build = (r: RepoWeb, gitlab: string, github: string) => (r.web && r.host ? `${r.web}/${r.host === "gitlab" ? gitlab : github}` : null);

export const commitUrl = (r: RepoWeb, sha: string) => build(r, `-/commit/${sha}`, `commit/${sha}`);
export const branchUrl = (r: RepoWeb, branch: string) => build(r, `-/tree/${path(branch)}`, `tree/${path(branch)}`);
export const requestUrl = (r: RepoWeb, n: number) => build(r, `-/merge_requests/${n}`, `pull/${n}`);
/** หน้าค้นหา MR หรือ PR ของ branch ใช้เมื่อเครื่องไม่รู้เลข */
export const findRequestUrl = (r: RepoWeb, branch: string) => build(r, `-/merge_requests?${new URLSearchParams({ scope: "all", state: "all", source_branch: branch })}`, `pulls?${new URLSearchParams({ q: `is:pr head:${branch}` })}`);
/** ชื่อที่คนใช้เรียก เช่น !41 ใน GitLab และ #41 ใน GitHub */
export const requestName = (host: RepoWeb["host"], n: number) => (host === "github" ? `PR #${n}` : `MR !${n}`);
/** กลุ่มและชื่อ repo เช่น shop/web */
export const webName = (web: string) => new URL(web).pathname.slice(1);
