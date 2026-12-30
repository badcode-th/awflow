/** ส่งข้อความของคนเข้าแชตเดิมของ Claude Code หรือ Codex */
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import { findChat, type Agent } from "./chats";
import { say } from "./say";
import { hermesUpdated } from "./hermes";
import { zcodeUpdated } from "./zcode";

export interface AgentOptions { command: string; args: string[]; timeoutMs: number; agent?: Agent }
export interface AgentResult { ok: boolean; text: string }

/** แชตที่เพิ่งมีการเขียนถือว่ากำลังทำงาน ห้ามส่งซ้อน */
export async function sessionBusy(session: string, quietMs = 20_000): Promise<boolean> {
  const chat = await findChat(session), s = chat && await stat(chat.file).catch(() => null);
  if (!s) return false;
  // แชตของ ZCode และ Hermes ใช้ไฟล์ร่วมกัน จึงดูเวลาของแชตนั้นเอง
  return Date.now() - (chat.agent === "zcode" ? zcodeUpdated(session) ?? 0 : chat.agent === "hermes" ? hermesUpdated(session) ?? 0 : s.mtimeMs) < quietMs;
}

/**
 * ข้อความนี้มาจากคนที่กดบนเว็บจริง จึงไม่ตั้ง AIDLC_UNATTENDED และไม่แตะ AIDLC_SKIP_HUMAN_PRESENCE_GUARD
 * ถ้าเครื่องตั้งตัวแปรข้ามการตรวจไว้ เราตัดออก เพื่อให้ AI-DLC ตรวจตามปกติเสมอ
 * Codex รัน hook ของโปรเจกต์เมื่อเจ้าของเครื่องกด trust แล้วเท่านั้น เราไม่ข้ามขั้นนั้น ถ้ายังไม่กด AI-DLC จะไม่บันทึกและเว็บจะบอกตามจริง
 */
export function resumeWithMessage(cwd: string, session: string, message: string, o: AgentOptions): Promise<AgentResult> {
  const env = { ...process.env }, codex = o.agent === "codex", zcode = o.agent === "zcode", hermes = o.agent === "hermes";
  // ต้องระบุโหมดเสมอ เพราะ ZCode แบบไม่เปิดหน้าจอใช้ yolo เป็นค่าเริ่มต้น --mode จึงอยู่ท้ายสุด
  const argv = hermes ? [...o.args, "chat", "-Q", "--resume", session, `--query=${message}`]
    : zcode ? [...o.args, "--resume", session, "--cwd", cwd, "--json", "--prompt", message.startsWith("-") ? ` ${message}` : message, "--mode", "edit"]
    : codex ? ["exec", ...o.args, "resume", session, "-"] : ["-p", ...(session ? ["--resume", session] : []), "--output-format", "json", ...o.args];
  delete env.AIDLC_UNATTENDED;
  delete env.AIDLC_SKIP_HUMAN_PRESENCE_GUARD;
  // Hermes: ไม่ส่งต่อโหมดข้ามการขออนุญาตจากเทอร์มินัลที่เปิดตัวเชื่อม
  if (o.agent === "hermes") { delete env.HERMES_YOLO_MODE; delete env.HERMES_ACCEPT_HOOKS; }
  return new Promise((resolve) => {
    // ข้อความไปทาง stdin จึงไม่ถูกตีความเป็นตัวเลือกของคำสั่งหรือ shell
    const child = spawn(o.command, argv, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), o.timeoutMs);
    child.stdout.on("data", (b) => (out += b));
    child.stderr.on("data", (b) => (err = (err + b).slice(-4000)));
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, text: say(`เปิด ${o.command} ไม่ได้: ${e.message}`, `Could not start ${o.command}: ${e.message}`) }); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      // codex exec พิมพ์คำตอบสุดท้ายออก stdout ส่วนความคืบหน้าอยู่ใน stderr
      if ((codex || hermes) && code === 0) return resolve({ ok: true, text: out.trim() });
      try {
        if (zcode && code === 0) return resolve({ ok: true, text: (JSON.parse(out) as { response?: string }).response ?? "" });
        const r = JSON.parse(out) as { is_error?: boolean; result?: string; permission_denials?: { tool_input?: { command?: string }; tool_name: string }[] };
        const denied = (r.permission_denials ?? []).map((d) => d.tool_input?.command ?? d.tool_name);
        const note = denied.length ? say(`\nคำสั่งที่ไม่ได้รับอนุญาตบนเครื่องนี้: ${[...new Set(denied)].join(" | ")}`, `\nCommands not allowed on this machine: ${[...new Set(denied)].join(" | ")}`) : "";
        resolve({ ok: !r.is_error && code === 0, text: (r.result ?? "") + note });
      } catch {
        resolve({ ok: false, text: signal ? say(`หยุดเพราะเกินเวลา (${signal})`, `Stopped after the time limit (${signal})`) : err || out.slice(-2000) || say(`จบด้วยรหัส ${code}`, `Exited with code ${code}`) });
      }
    });
    // agent อาจจบก่อนอ่าน stdin (EPIPE บน Linux) ผลการส่งตัดสินจาก exit code ไม่ใช่จากการเขียน
    child.stdin.on("error", () => {});
    child.stdin.end(zcode || hermes ? undefined : message);
  });
}
