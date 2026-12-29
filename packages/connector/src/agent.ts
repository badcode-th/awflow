/** ส่งข้อความของคนเข้าแชต Claude Code เดิม */
import { spawn } from "node:child_process";
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { say } from "./say";

export interface AgentOptions { command: string; args: string[]; timeoutMs: number }
export interface AgentResult { ok: boolean; text: string }

/** แชตที่เพิ่งมีการเขียนถือว่ากำลังทำงาน ห้ามส่งซ้อน */
export async function sessionBusy(session: string, quietMs = 20_000): Promise<boolean> {
  const base = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(homedir(), ".claude"), "projects");
  for (const dir of await readdir(base).catch(() => [] as string[])) {
    const s = await stat(path.join(base, dir, `${session}.jsonl`)).catch(() => null);
    if (s) return Date.now() - s.mtimeMs < quietMs;
  }
  return false;
}

/**
 * ข้อความนี้มาจากคนที่กดบนเว็บจริง จึงไม่ตั้ง AIDLC_UNATTENDED และไม่แตะ AIDLC_SKIP_HUMAN_PRESENCE_GUARD
 * ถ้าเครื่องตั้งตัวแปรข้ามการตรวจไว้ เราตัดออก เพื่อให้ AI-DLC ตรวจตามปกติเสมอ
 */
export function resumeWithMessage(cwd: string, session: string, message: string, o: AgentOptions): Promise<AgentResult> {
  const env = { ...process.env };
  delete env.AIDLC_UNATTENDED;
  delete env.AIDLC_SKIP_HUMAN_PRESENCE_GUARD;
  return new Promise((resolve) => {
    // ข้อความไปทาง stdin จึงไม่ถูกตีความเป็นตัวเลือกของคำสั่งหรือ shell
    const child = spawn(o.command, ["-p", "--resume", session, "--output-format", "json", ...o.args], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), o.timeoutMs);
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (err = (err + b).slice(-4000)));
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, text: say(`เปิด ${o.command} ไม่ได้: ${e.message}`, `Could not start ${o.command}: ${e.message}`) }); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      try {
        const r = JSON.parse(out) as { is_error?: boolean; result?: string; permission_denials?: { tool_input?: { command?: string }; tool_name: string }[] };
        const denied = (r.permission_denials ?? []).map((d) => d.tool_input?.command ?? d.tool_name);
        const note = denied.length ? say(`\nคำสั่งที่ไม่ได้รับอนุญาตบนเครื่องนี้: ${[...new Set(denied)].join(" | ")}`, `\nCommands not allowed on this machine: ${[...new Set(denied)].join(" | ")}`) : "";
        resolve({ ok: !r.is_error && code === 0, text: (r.result ?? "") + note });
      } catch {
        resolve({ ok: false, text: signal ? say(`หยุดเพราะเกินเวลา (${signal})`, `Stopped after the time limit (${signal})`) : err || out.slice(-2000) || say(`จบด้วยรหัส ${code}`, `Exited with code ${code}`) });
      }
    });
    child.stdin.end(message);
  });
}
