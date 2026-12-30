/** ให้ระบบของเครื่องเปิดตัวเชื่อมเอง หนึ่งบริการต่อหนึ่งโฟลเดอร์โปรเจกต์ เจ้าของเครื่องเป็นคนสั่งเปิดและปิดเท่านั้น */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { say } from "./say";
import { zcodeCommand } from "./zcode";

/** รหัสจบที่บอกให้ระบบเปิดใหม่ทันที ใช้ตอนไฟล์ตัวเชื่อมถูกอัปเดต จบด้วย 0 แปลว่าไม่ต้องเปิดใหม่ */
export const RESTART = 75;
export interface Contact { pid: number; at: number; ok: boolean; busy: boolean; problem?: string }
export interface Service { label: string; root: string; node: string; script: string; args: string[]; env: Record<string, string>; log: string }

const id = (root: string) => createHash("sha256").update(root).digest("hex").slice(0, 10);
const label = (root: string) => `dev.awflow.${id(root)}`;
const contactFile = (home: string, root: string) => path.join(home, "run", `${id(root)}.json`);
export const logFile = (home: string, root: string) => path.join(home, "logs", `${id(root)}.log`);
const unitFile = (root: string) => process.platform === "darwin" ? path.join(homedir(), "Library/LaunchAgents", `${label(root)}.plist`) : path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "systemd/user", `${label(root)}.service`);

function save(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text, { mode: 0o600 });
  renameSync(temp, file);
}
export const saveContact = (home: string, root: string, c: Omit<Contact, "pid" | "at">) => { try { save(contactFile(home, root), JSON.stringify({ ...c, pid: process.pid, at: Date.now() })); } catch { /* ใช้บอกสถานะเท่านั้น */ } };
export function readContact(home: string, root: string): Contact | null { try { return JSON.parse(readFileSync(contactFile(home, root), "utf8")) as Contact; } catch { return null; } }
export function trimLog(home: string, root: string) { try { const f = logFile(home, root); if (statSync(f).size > 1_000_000) truncateSync(f); } catch { /* ยังไม่มี log */ } }

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const renderPlist = (s: Service) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${xml(s.label)}</string>
  <key>ProgramArguments</key><array>${[s.node, s.script, "start", "--background", "--dir", s.root, ...s.args].map((a) => `<string>${xml(a)}</string>`).join("")}</array>
  <key>WorkingDirectory</key><string>${xml(s.root)}</string>
  <key>EnvironmentVariables</key><dict>${Object.entries(s.env).map(([k, v]) => `<key>${xml(k)}</key><string>${xml(v)}</string>`).join("")}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(s.log)}</string>
  <key>StandardErrorPath</key><string>${xml(s.log)}</string>
</dict></plist>
`;
const unitText = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%")}"`;
export const renderUnit = (s: Service) => `[Unit]
Description=awflow connector
StartLimitIntervalSec=0

[Service]
ExecStart=${[s.node, s.script, "start", "--background", "--dir", s.root, ...s.args].map((a) => unitText(a).replace(/\$/g, "$$$$")).join(" ")}
WorkingDirectory=${s.root.replace(/%/g, "%%")}
${Object.entries(s.env).map(([k, v]) => `Environment=${unitText(`${k}=${v}`)}`).join("\n")}
Restart=on-failure
RestartSec=10
StandardOutput=append:${s.log.replace(/%/g, "%%")}
StandardError=append:${s.log.replace(/%/g, "%%")}

[Install]
WantedBy=default.target
`;

/** หาโปรแกรมตาม PATH โดยไม่ตาม symlink เพราะที่อยู่จริงของ Homebrew เปลี่ยนทุกครั้งที่อัปเดต */
export function which(command: string): string | null {
  if (command.includes("/")) return existsSync(command) ? path.resolve(command) : null;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute)) {
    const file = path.join(dir, command);
    try { accessSync(file, constants.X_OK); if (statSync(file).isFile()) return file; } catch { /* ดูโฟลเดอร์ถัดไป */ }
  }
  return null;
}

const quiet = (command: string, args: string[]) => execFileSync(command, args, { encoding: "utf8", stdio: "pipe", timeout: 60_000 });
const real = (p: string) => { try { return realpathSync(p); } catch { return path.resolve(p); } };
function cwdOf(pid: number): string | null {
  try { return process.platform === "linux" ? readlinkSync(`/proc/${pid}/cwd`) : /^n(.+)$/m.exec(quiet("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"]))?.[1] ?? null; } catch { return null; }
}
/** ตัวเชื่อมอื่นที่ดูโฟลเดอร์เดียวกัน สองตัวพร้อมกันอาจส่งผลอนุมัติเข้าแชตซ้ำ รุ่นเก่าไม่เขียนไฟล์บอกไว้ จึงดูจากรายการโปรแกรม */
export function otherConnectors(root: string): { pid: number; background: boolean }[] {
  let list = "";
  try { list = quiet("ps", ["-axwwo", "pid=,args="]); } catch { return []; }
  return list.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+\S*node\s[^&|;]*awflow\.mjs\s+(?:start|run)\b(.*)$/.exec(line), pid = Number(m?.[1]);
    if (!m || pid === process.pid) return [];
    const dir = /\s--dir[= ](.+?)(?=\s--|$)/.exec(m[2])?.[1], cwd = dir && path.isAbsolute(dir) ? dir : cwdOf(pid);
    return cwd && real(dir ? path.resolve(cwd, dir) : cwd) === real(root) ? [{ pid, background: /\s--background\b/.test(m[2]) }] : [];
  });
}

const domain = () => `gui/${process.getuid!()}`;
export const isOn = (root: string) => existsSync(unitFile(root));
function loaded(root: string) {
  try {
    if (process.platform === "darwin") quiet("launchctl", ["print", `${domain()}/${label(root)}`]);
    else quiet("systemctl", ["--user", "is-active", `${label(root)}.service`]);
    return true;
  } catch { return false; }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ตรวจทุกอย่างที่ทำให้เปิดไม่ได้ก่อนใช้รหัสจับคู่ เพราะรหัสใช้ได้ครั้งเดียว */
export function checkBackground(root: string, script: string) {
  if (process.platform !== "darwin" && process.platform !== "linux") throw new Error(say("ทำงานเบื้องหลังได้เฉพาะ macOS และ Linux ใช้คำสั่ง start แทน", "Running in the background works on macOS and Linux only. Use start instead"));
  if (process.platform === "linux") try { quiet("systemctl", ["--user", "show-environment"]); } catch { throw new Error(say("เครื่องนี้ไม่มี systemd ของผู้ใช้ ใช้คำสั่ง start แทน", "This machine has no systemd user session. Use start instead")); }
  if (!script.endsWith(".mjs")) throw new Error(say("เปิดเบื้องหลังได้จากไฟล์ awflow.mjs ที่ดาวน์โหลดจากเว็บเท่านั้น", "The background service needs the awflow.mjs file downloaded from the web"));
  if (/[\n\r]/.test(root)) throw new Error(say("ชื่อโฟลเดอร์ใช้ไม่ได้", "This folder name cannot be used"));
  if (!which(process.env.AWFLOW_CLAUDE ?? "claude") && !which(process.env.AWFLOW_CODEX ?? "codex") && !zcodeCommand(Boolean(which("zcode"))) && !which(process.env.AWFLOW_HERMES ?? "hermes")) throw new Error(say("ไม่พบคำสั่ง claude หรือ codex บนเครื่องนี้ ติดตั้งก่อนแล้วลองใหม่", "Neither the claude nor the codex command was found. Install one, then try again"));
  const open = otherConnectors(root).find((p) => !p.background);
  if (open) throw new Error(say(`มีตัวเชื่อมเปิดอยู่ในเทอร์มินัล (โปรเซส ${open.pid}) ให้เจ้าของเครื่องกด Ctrl+C ที่หน้าต่างนั้นก่อน แล้วลองใหม่`, `A connector is open in a terminal (process ${open.pid}). The machine owner presses Ctrl+C there first, then try again`));
}

const KEEP = ["PATH", "AWFLOW_HOME", "AWFLOW_CLAUDE", "AWFLOW_CODEX", "AWFLOW_ZCODE", "AWFLOW_HERMES", "HERMES_HOME", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "LANG", "NODE_EXTRA_CA_CERTS", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"];
/** เปิดบริการแล้วรอจนติดต่อเว็บได้จริง คืนปัญหาเป็นข้อความเมื่อยังติดต่อไม่ได้ */
export async function turnOn(o: { root: string; home: string; script: string; args: string[]; restart?: boolean; waitMs?: number }): Promise<string | null> {
  const file = unitFile(o.root), log = logFile(o.home, o.root);
  const env: Record<string, string> = { AWFLOW_LANG: say("th", "en") };
  for (const k of KEEP) if (process.env[k]) env[k] = process.env[k]!;
  const service: Service = { label: label(o.root), root: o.root, node: which("node") ?? process.execPath, script: o.script, args: o.args, env, log };
  const text = process.platform === "darwin" ? renderPlist(service) : renderUnit(service);
  const same = existsSync(file) && readFileSync(file, "utf8") === text;
  const began = Date.now(), running = loaded(o.root) && otherConnectors(o.root).some((p) => p.background);
  // เปิดอยู่แล้วและตั้งค่าเหมือนเดิม ไม่ต้องหยุด ไฟล์ที่อัปเดตแล้วตัวเชื่อมจะเปิดใหม่เองเมื่อ agent ว่าง
  if (!same || !running || o.restart) {
    if (running && readContact(o.home, o.root)?.busy) throw new Error(say("agent กำลังทำงานที่เว็บส่งไป รอให้เสร็จก่อนแล้วลองใหม่", "The agent is working on something the web sent. Wait until it finishes, then try again"));
    mkdirSync(path.dirname(log), { recursive: true, mode: 0o700 });
    save(file, text);
    if (process.platform === "darwin") {
      try { quiet("launchctl", ["bootout", `${domain()}/${label(o.root)}`]); } catch { /* ยังไม่เคยเปิด */ }
      // หลัง bootout ระบบใช้เวลาครู่หนึ่งก่อนรับบริการชื่อเดิม
      for (let i = 0; ; i++) try { quiet("launchctl", ["bootstrap", domain(), file]); break; } catch (e) {
        if (i === 9) { rmSync(file, { force: true }); throw new Error(say(`macOS ไม่ยอมเปิดตัวเชื่อม: ${reason(e)}`, `macOS did not start the connector: ${reason(e)}`)); }
        await wait(1000);
      }
    } else try {
      quiet("systemctl", ["--user", "daemon-reload"]);
      quiet("systemctl", ["--user", "enable", `${label(o.root)}.service`]);
      quiet("systemctl", ["--user", "restart", `${label(o.root)}.service`]);
    } catch (e) { rmSync(file, { force: true }); throw new Error(say(`systemd ไม่ยอมเปิดตัวเชื่อม: ${reason(e)}`, `systemd did not start the connector: ${reason(e)}`)); }
  }
  const until = began + (o.waitMs ?? 45_000);
  for (;;) {
    const c = readContact(o.home, o.root), fresh = c && c.at > began ? c : null;
    if (fresh?.ok) return null;
    if (Date.now() > until) return fresh?.problem ?? say(`ยังไม่มีสัญญาณจากตัวเชื่อม ดูที่ ${log}`, `No sign of the connector yet. See ${log}`);
    await wait(500);
  }
}
const reason = (e: unknown) => ((e as { stderr?: string }).stderr || (e as Error).message).trim();

/** คืน true เมื่อเคยเปิดไว้ */
export function turnOff(root: string, home: string): boolean {
  const file = unitFile(root), had = existsSync(file);
  if (process.platform === "darwin") { try { quiet("launchctl", ["bootout", `${domain()}/${label(root)}`]); } catch { /* ไม่ได้เปิดอยู่ */ } }
  else if (had) { try { quiet("systemctl", ["--user", "disable", "--now", `${label(root)}.service`]); } catch { /* ไม่ได้เปิดอยู่ */ } }
  rmSync(file, { force: true });
  rmSync(contactFile(home, root), { force: true });
  return had;
}
