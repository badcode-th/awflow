import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import type { DeliveryReport, SyncRequest, SyncResponse } from "./protocol";
import { resumeWithMessage, sessionBusy } from "./agent";
import { Runner } from "./runner";
import { findChat } from "./chats";
import { say } from "./say";
import { connectorBuild } from "./build";
import { runPlan } from "./plan";
import { runTemplates, type StoredPairing } from "./templates";

const HELP = say(`ตัวเชื่อม awflow

  node ~/.awflow/awflow.mjs start --url http://localhost:3000 --code รหัสจับคู่   จับคู่ครั้งแรกแล้วทำงานต่อเลย
  node ~/.awflow/awflow.mjs start                                              ครั้งต่อไป
  node ~/.awflow/awflow.mjs templates [--out folder] [--replace]                 ดึงแม่แบบเอกสารของทีม
  node ~/.awflow/awflow.mjs plan                                               นำขั้นที่เปิดปิดบนเว็บลงโปรเจกต์

รันในโฟลเดอร์โปรเจกต์ที่มี aidlc/ หรือระบุด้วย --dir /path/to/workspace

ตัวเลือก
  --claude-args "..."   ตัวเลือกเพิ่มให้ claude เช่น "--model sonnet" (ค่าเริ่มต้น --permission-mode acceptEdits)
  --codex-args "..."    ตัวเลือกเพิ่มให้ codex exec (ค่าเริ่มต้น --sandbox workspace-write)
  --interval 3          วินาทีระหว่างการตรวจ
  --no-commits          ไม่ส่งข้อมูล commit ของ Git
`, `awflow connector

  node ~/.awflow/awflow.mjs start --url http://localhost:3000 --code PAIRING_CODE   pair once, then keep working
  node ~/.awflow/awflow.mjs start                                                   next time
  node ~/.awflow/awflow.mjs templates [--out folder] [--replace]                      get the team's document templates
  node ~/.awflow/awflow.mjs plan                                                    put the stages chosen on the web into this project

Run it in the project folder that has aidlc/, or pass --dir /path/to/workspace

Options
  --claude-args "..."   extra options for claude, such as "--model sonnet" (default --permission-mode acceptEdits)
  --codex-args "..."    extra options for codex exec (default --sandbox workspace-write)
  --interval 3          seconds between checks
  --no-commits          do not send Git commit information
`);
type Conf = StoredPairing;
const confDir = process.env.AWFLOW_HOME ?? path.join(homedir(), ".awflow");
const confFile = path.join(confDir, "machines.json");
const load = (): Record<string, Conf> => (existsSync(confFile) ? JSON.parse(readFileSync(confFile, "utf8")) : {});

async function call<T>(url: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ?? say(`เว็บตอบ ${res.status}`, `The server answered ${res.status}`)), { status: res.status });
  return data;
}

async function main() {
  const { positionals: [cmd], values: v } = parseArgs({
    allowPositionals: true,
    options: { url: { type: "string" }, code: { type: "string" }, dir: { type: "string" }, out: { type: "string" }, name: { type: "string" }, replace: { type: "boolean" }, "claude-args": { type: "string" }, "codex-args": { type: "string" }, interval: { type: "string" }, "no-commits": { type: "boolean" } },
  });
  const root = path.resolve(v.dir ?? process.cwd());
  if ((cmd === "pair" || cmd === "start") && v.url && v.code) {
    if (!existsSync(path.join(root, "aidlc"))) throw new Error(say(`ไม่พบโฟลเดอร์ aidlc/ ใน ${root}`, `No aidlc/ folder in ${root}`));
    const url = v.url.replace(/\/$/, "");
    const name = v.name ?? hostname();
    const r = await call<{ token: string; project: string }>(`${url}/api/connector/pair`, { code: v.code, name });
    mkdirSync(confDir, { recursive: true, mode: 0o700 });
    writeFileSync(confFile, JSON.stringify({ ...load(), [root]: { url, token: r.token, name } }, null, 2), { mode: 0o600 });
    chmodSync(confFile, 0o600);
    console.log(say(`จับคู่กับโปรเจกต์ "${r.project}" แล้ว`, `Paired with project "${r.project}"`));
    if (cmd === "pair") return;
  }
  if (cmd !== "run" && cmd !== "start" && cmd !== "templates" && cmd !== "plan") return console.log(HELP);
  const conf = load()[root];
  if (!conf) throw new Error(say(`ยังไม่ได้จับคู่ ${root} กับเว็บ ขอคำสั่งจับคู่จากหน้า "สิทธิ์และเครื่อง"`, `${root} is not paired yet. Get the command from Access and machines`));
  if (cmd === "plan") return runPlan(root, conf);
  if (cmd === "templates") return runTemplates(root, conf, v.out, Boolean(v.replace));
  const args = v["claude-args"]?.split(/\s+/).filter(Boolean) ?? ["--permission-mode", "acceptEdits"], codexArgs = v["codex-args"]?.split(/\s+/).filter(Boolean) ?? ["--sandbox", "workspace-write"];
  const log = (s: string) => console.log(`${new Date().toLocaleTimeString("th-TH")} ${s}`);
  const runner = new Runner({
    root, build: connectorBuild(), log, busy: (s) => sessionBusy(s), noCommits: Boolean(v["no-commits"]),
    sync: (b: SyncRequest) => call<SyncResponse>(`${conf.url}/api/connector/sync`, b, conf.token),
    report: async (id: string, r: DeliveryReport) => { await call(`${conf.url}/api/connector/deliveries/${id}`, r, conf.token); },
    send: async (s, m) => ((await findChat(s))?.agent === "codex"
      ? resumeWithMessage(root, s, m, { agent: "codex", command: process.env.AWFLOW_CODEX ?? "codex", args: codexArgs, timeoutMs: 60 * 60_000 })
      : resumeWithMessage(root, s, m, { command: process.env.AWFLOW_CLAUDE ?? "claude", args, timeoutMs: 60 * 60_000 })),
  });
  let stop = false;
  process.on("SIGINT", () => { stop = true; log(say("กำลังหยุด รอเทิร์นที่ค้างอยู่จบ", "Stopping after the current turn ends")); });
  process.on("SIGTERM", () => { stop = true; });
  log(say(`เริ่มติดตาม ${root}`, `Watching ${root}`));
  let bad = 0;
  while (!stop) {
    try {
      await runner.tick();
      if (bad) log(say("ติดต่อเว็บได้แล้ว", "Connected again"));
      bad = 0;
    } catch (e) {
      if ((e as { status?: number }).status === 401) throw new Error(say("เครื่องนี้ถูกยกเลิกสิทธิ์ ต้องจับคู่ใหม่", "This machine was disconnected. Pair it again"));
      if (bad++ === 0) log(say(`ติดต่อเว็บไม่ได้: ${(e as Error).message} จะลองใหม่เรื่อยๆ`, `Cannot reach the server: ${(e as Error).message}. Trying again`));
    }
    await new Promise((r) => setTimeout(r, Math.min(60, Number(v.interval ?? 3) * Math.max(1, bad)) * 1000));
  }
  await runner.idle();
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
