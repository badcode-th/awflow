import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import type { DeliveryReport, SyncRequest, SyncResponse } from "./protocol";
import { resumeWithMessage, sessionBusy } from "./agent";
import { Runner } from "./runner";

const HELP = `ตัวเชื่อม awflow

  npm run connector -- pair --url http://localhost:3000 --code รหัสจับคู่ --dir /path/to/workspace
  npm run connector -- run --dir /path/to/workspace

ตัวเลือกของ run
  --claude-args "..."   ตัวเลือกเพิ่มให้ claude เช่น "--model sonnet" (ค่าเริ่มต้น --permission-mode acceptEdits)
  --interval 3          วินาทีระหว่างการตรวจ
`;
interface Conf { url: string; token: string; name: string }
const confDir = process.env.AWFLOW_HOME ?? path.join(homedir(), ".awflow");
const confFile = path.join(confDir, "machines.json");
const load = (): Record<string, Conf> => (existsSync(confFile) ? JSON.parse(readFileSync(confFile, "utf8")) : {});

async function call<T>(url: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(url, {
    method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(data.error ?? `เว็บตอบ ${res.status}`), { status: res.status });
  return data;
}

async function main() {
  const { positionals: [cmd], values: v } = parseArgs({
    allowPositionals: true,
    options: { url: { type: "string" }, code: { type: "string" }, dir: { type: "string" }, name: { type: "string" }, "claude-args": { type: "string" }, interval: { type: "string" } },
  });
  const root = path.resolve(v.dir ?? process.cwd());
  if (cmd === "pair" && v.url && v.code) {
    if (!existsSync(path.join(root, "aidlc"))) throw new Error(`ไม่พบโฟลเดอร์ aidlc/ ใน ${root}`);
    const url = v.url.replace(/\/$/, "");
    const name = v.name ?? hostname();
    const r = await call<{ token: string; project: string }>(`${url}/api/connector/pair`, { code: v.code, name });
    mkdirSync(confDir, { recursive: true, mode: 0o700 });
    writeFileSync(confFile, JSON.stringify({ ...load(), [root]: { url, token: r.token, name } }, null, 2), { mode: 0o600 });
    chmodSync(confFile, 0o600);
    console.log(`จับคู่กับโปรเจกต์ "${r.project}" แล้ว รันต่อด้วย: npm run connector -- run --dir ${root}`);
    return;
  }
  if (cmd !== "run") return console.log(HELP);
  const conf = load()[root];
  if (!conf) throw new Error(`ยังไม่ได้จับคู่ ${root} กับเว็บ`);
  const args = v["claude-args"]?.split(/\s+/).filter(Boolean) ?? ["--permission-mode", "acceptEdits"];
  const log = (s: string) => console.log(`${new Date().toLocaleTimeString("th-TH")} ${s}`);
  const runner = new Runner({
    root, log, busy: (s) => sessionBusy(s),
    sync: (b: SyncRequest) => call<SyncResponse>(`${conf.url}/api/connector/sync`, b, conf.token),
    report: async (id: string, r: DeliveryReport) => { await call(`${conf.url}/api/connector/deliveries/${id}`, r, conf.token); },
    send: (s, m) => resumeWithMessage(root, s, m, { command: process.env.AWFLOW_CLAUDE ?? "claude", args, timeoutMs: 60 * 60_000 }),
  });
  let stop = false;
  process.on("SIGINT", () => { stop = true; log("กำลังหยุด รอเทิร์นที่ค้างอยู่จบ"); });
  process.on("SIGTERM", () => { stop = true; });
  log(`เริ่มติดตาม ${root}`);
  let bad = 0;
  while (!stop) {
    try {
      await runner.tick();
      if (bad) log("ติดต่อเว็บได้แล้ว");
      bad = 0;
    } catch (e) {
      if ((e as { status?: number }).status === 401) throw new Error("เครื่องนี้ถูกยกเลิกสิทธิ์ ต้องจับคู่ใหม่");
      if (bad++ === 0) log(`ติดต่อเว็บไม่ได้: ${(e as Error).message} จะลองใหม่เรื่อยๆ`);
    }
    await new Promise((r) => setTimeout(r, Math.min(60, Number(v.interval ?? 3) * Math.max(1, bad)) * 1000));
  }
  await runner.idle();
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
