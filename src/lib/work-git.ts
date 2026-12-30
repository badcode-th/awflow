import type { WorkPush, WorkRequest } from "@/lib/types";

/** หนึ่งบรรทัดต่อหนึ่ง branch พร้อม MR หรือ PR ของ branch นั้น */
export interface GitRow { key: string; repo: string; branch: string | null; push: WorkPush | null; requests: WorkRequest[]; merged: boolean }

export function gitRows(pushes: readonly WorkPush[], requests: readonly WorkRequest[]): GitRow[] {
  const left = new Set(requests);
  const rows = pushes.map((p): GitRow => {
    const mine = requests.filter((r) => r.repo === p.repo && r.branch === p.branch);
    for (const r of mine) left.delete(r);
    // branch เดิมเปิด MR ใหม่ได้ ถ้ายังมีอันที่ไม่ merge ต้องเห็นอยู่ในกลุ่มที่ค้าง
    return { key: `${p.repo} ${p.branch}`, repo: p.repo, branch: p.branch, push: p, requests: mine, merged: mine.some((r) => !r.merged) ? false : p.merged || mine.length > 0 };
  });
  return [...rows, ...[...left].map((r): GitRow => ({ key: `${r.repo} !${r.number}`, repo: r.repo, branch: r.branch, push: null, requests: [r], merged: r.merged }))];
}
