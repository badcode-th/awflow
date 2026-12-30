/** เรียก git แบบอ่านอย่างเดียว ไม่ติดต่อเครือข่าย ไม่รัน hook ของ repo */
import { execFile as execFileCallback } from "node:child_process";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
// GIT_DIR และพวกเดียวกันอาจชี้ไป repo อื่น ส่วน lazy fetch ทำให้ partial clone ติดต่อเซิร์ฟเวอร์เอง
const gitEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" } as unknown as NodeJS.ProcessEnv;
const gitArgs = ["--literal-pathspecs", "--no-pager", "--no-lazy-fetch", "-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null"];

export async function git(root: string, args: string[]): Promise<string> {
  const result = await execFile("git", [...gitArgs, ...args], { cwd: root, env: gitEnv, shell: false, timeout: 5_000, maxBuffer: 1024 * 1024, windowsHide: true, encoding: "utf8" });
  return result.stdout;
}
/** ค่าว่างเมื่อ git ตอบไม่ได้ */
export const tryGit = (root: string, args: string[]) => git(root, args).then((s) => s.trim(), () => "");
