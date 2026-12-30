/** รายการ repo อ้างอิงของโปรเจกต์ เว็บและตัวเชื่อมตรวจด้วยกฎเดียวกัน เพราะที่อยู่จากเว็บกลายเป็นคำสั่ง git บนเครื่องของคนอื่น */
export interface ContextRepo { name: string; url: string; branch: string | null; note: string | null }

export const MAX_CONTEXT_REPOS = 30;
const HOST = "[a-z0-9][a-z0-9.-]*", PATH = "[\\w~][\\w.~-]*(?:/[\\w.~-]+)*";
const HTTPS = new RegExp(`^https://${HOST}(?::\\d{1,5})?/${PATH}/?$`, "i");
const SSH = new RegExp(`^ssh://(?:[a-z0-9_][\\w.-]*@)?${HOST}(?::\\d{1,5})?/${PATH}/?$`, "i");
const SCP = new RegExp(`^(?:[a-z0-9_][\\w.-]*@)?${HOST}:/?${PATH}/?$`, "i");

/** เฉพาะ https และ ssh ที่ไม่มีรหัสผ่านหรือ token ในที่อยู่ รูปแบบอื่นของ git สั่งรันโปรแกรมหรืออ่านไฟล์ในเครื่องได้ */
export const validRepoUrl = (v: unknown): v is string => typeof v === "string" && v.length <= 500 && (HTTPS.test(v) || SSH.test(v) || SCP.test(v)) && !v.split(/[/:]/).some((p) => p === "." || p === "..");
export const validRepoName = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9_][\w.-]{0,99}$/i.test(v) && !/\.(git|lock)$/i.test(v);
export const validBranch = (v: unknown): v is string => typeof v === "string" && /^[\w][\w./+#@-]{0,199}$/.test(v) && !/\.\.|\/\/|@\{|\/\.|[/.]$|\.lock(\/|$)/.test(v);
export const validNote = (v: unknown): v is string => typeof v === "string" && v.length <= 200 && !/[\0-\x1f\x7f\u2028\u2029]/.test(v);
export const validContextRepo = (v: unknown): v is ContextRepo => {
  const r = v as Partial<ContextRepo> | null;
  return !!r && typeof r === "object" && validRepoName(r.name) && validRepoUrl(r.url) && (r.branch === null || validBranch(r.branch)) && (r.note === null || validNote(r.note));
};
/** ส่วนท้ายของที่อยู่ ใช้เป็นชื่อโฟลเดอร์ */
export const urlParts = (url: string) => url.replace(/^\w+:\/\/[^/]+/, "").replace(/^[^/]*:/, "").replace(/\/+$/, "").replace(/\.git$/i, "").split("/").filter(Boolean);
