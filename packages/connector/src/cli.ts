import { fixMessage, intents, NO_PUSH, prepareBranch } from "./autofix";
import { behindUpstream } from "./git";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { DeliveryReport, SyncRequest, SyncResponse } from "./protocol";
import { resumeWithMessage, sessionBusy } from "./agent";
import { Runner } from "./runner";
import { chatOpen, findChat } from "./chats";
import { zcodeCommand } from "./zcode";
import { desktopNotice } from "./desktop";
import { say } from "./say";
import { connectorBuild } from "./build";
import { runPlan } from "./plan";
import { runContext } from "./context";
import { runTemplates, type StoredPairing } from "./templates";
import { checkBackground, isOn, logFile, otherConnectors, readContact, RESTART, saveContact, trimLog, turnOff, turnOn, which } from "./background";
import { runSync, runUpdate } from "./sync-all";
import { writeSkill } from "./skill";

const HELP = say(`ตัวเชื่อม awflow

  node ~/.awflow/awflow.mjs on --url http://localhost:3000 --code รหัสจับคู่      จับคู่ครั้งแรก แล้วทำงานเองเบื้องหลังทุกครั้งที่เข้าเครื่อง
  node ~/.awflow/awflow.mjs on                                                 เปิดให้ทำงานเบื้องหลัง เมื่อจับคู่ไว้แล้ว
  node ~/.awflow/awflow.mjs off                                                หยุดและเลิกเปิดเอง
  node ~/.awflow/awflow.mjs status                                             ดูว่าทำงานอยู่ไหม
  node ~/.awflow/awflow.mjs sync                                               ดึงขั้น repo อ้างอิง และแม่แบบในครั้งเดียว
  node ~/.awflow/awflow.mjs update                                             เปลี่ยนเป็นตัวเชื่อมรุ่นล่าสุดจากเว็บ
  node ~/.awflow/awflow.mjs start                                              ทำงานในเทอร์มินัลนี้แทน กด Ctrl+C เพื่อหยุด
  node ~/.awflow/awflow.mjs templates [--out folder] [--replace]                 ดึงแม่แบบเอกสารของทีม
  node ~/.awflow/awflow.mjs plan                                               นำขั้นที่เปิดปิดบนเว็บลงโปรเจกต์
  node ~/.awflow/awflow.mjs autofix on|off                                     ให้เครื่องนี้เปิดงานแก้ bug เองหรือไม่
  node ~/.awflow/awflow.mjs context                                            ดึง repo อ้างอิงของโปรเจกต์มาให้ agent อ่าน

รันในโฟลเดอร์โปรเจกต์ที่มี aidlc/ หรือระบุด้วย --dir /path/to/workspace

ตัวเลือกของ on และ start
  --claude-args="..."   ตัวเลือกเพิ่มให้ claude เช่น "--model sonnet" (ค่าเริ่มต้น --permission-mode acceptEdits)
  --codex-args="..."    ตัวเลือกเพิ่มให้ codex exec (ค่าเริ่มต้น --sandbox workspace-write)
  --interval 3          วินาทีระหว่างการตรวจ
  --no-commits          ไม่ส่งข้อมูล commit ของ Git
`, `awflow connector

  node ~/.awflow/awflow.mjs on --url http://localhost:3000 --code PAIRING_CODE      pair once, then run by itself in the background from every login
  node ~/.awflow/awflow.mjs on                                                      run in the background, when already paired
  node ~/.awflow/awflow.mjs off                                                     stop, and do not start by itself
  node ~/.awflow/awflow.mjs status                                                  see if it is working
  node ~/.awflow/awflow.mjs sync                                                    get stages, reference repos and templates in one go
  node ~/.awflow/awflow.mjs update                                                  change to the newest connector from the web
  node ~/.awflow/awflow.mjs start                                                   run in this terminal instead. Ctrl+C stops it
  node ~/.awflow/awflow.mjs templates [--out folder] [--replace]                      get the team's document templates
  node ~/.awflow/awflow.mjs plan                                                    put the stages chosen on the web into this project
  node ~/.awflow/awflow.mjs autofix on|off                                          let this machine start bug fixes by itself
  node ~/.awflow/awflow.mjs context                                                 get the project's reference repos for the agent to read

Run it in the project folder that has aidlc/, or pass --dir /path/to/workspace

Options for on and start
  --claude-args="..."   extra options for claude, such as "--model sonnet" (default --permission-mode acceptEdits)
  --codex-args="..."    extra options for codex exec (default --sandbox workspace-write)
  --interval 3          seconds between checks
  --no-commits          do not send Git commit information
`);
type Conf = StoredPairing;
const confDir = process.env.AWFLOW_HOME ?? path.join(homedir(), ".awflow");
const confFile = path.join(confDir, "machines.json");
const store = (root: string, conf: Conf) => {
  mkdirSync(confDir, { recursive: true, mode: 0o700 });
  writeFileSync(confFile, JSON.stringify({ ...load(), [root]: conf }, null, 2), { mode: 0o600 });
  chmodSync(confFile, 0o600);
};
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
  const { positionals: [cmd, sub], values: v } = parseArgs({
    allowPositionals: true,
    options: { url: { type: "string" }, code: { type: "string" }, dir: { type: "string" }, out: { type: "string" }, name: { type: "string" }, replace: { type: "boolean" }, "claude-args": { type: "string" }, "codex-args": { type: "string" }, interval: { type: "string" }, "no-commits": { type: "boolean" }, background: { type: "boolean" } },
  });
  const root = path.resolve(v.dir ?? process.cwd()), script = fileURLToPath(import.meta.url);
  if (cmd === "on") checkBackground(root, script);
  if ((cmd === "pair" || cmd === "start" || cmd === "on") && v.url && v.code) {
    if (!existsSync(path.join(root, "aidlc"))) throw new Error(say(`ไม่พบโฟลเดอร์ aidlc/ ใน ${root}`, `No aidlc/ folder in ${root}`));
    const url = v.url.replace(/\/$/, "");
    const name = v.name ?? hostname();
    const r = await call<{ token: string; project: string }>(`${url}/api/connector/pair`, { code: v.code, name });
    store(root, { ...load()[root], url, token: r.token, name });
    console.log(say(`จับคู่กับโปรเจกต์ "${r.project}" แล้ว`, `Paired with project "${r.project}"`));
    if (cmd === "pair") return;
  }
  if (!cmd || !["autofix", "run", "start", "on", "off", "status", "sync", "update", "templates", "plan", "context"].includes(cmd)) return console.log(HELP);
  // หยุดได้เสมอ แม้การจับคู่จะหายไปแล้ว
  if (cmd === "off") {
    const working = readContact(confDir, root)?.busy, had = turnOff(root, confDir);
    return console.log(had ? say(`หยุดแล้ว และจะไม่เปิดเองอีก ผลอนุมัติจากเว็บจะรอจนกว่าจะเปิดใหม่${working ? " งานที่ agent ทำค้างอยู่ถูกหยุดด้วย ตรวจในแชต" : ""}`, `Stopped, and it will not start by itself. Approvals from the web wait until it is on again${working ? ". The agent was working on something, which was stopped too. Check the chat" : ""}`) : say("ไม่ได้เปิดให้ทำงานเบื้องหลังอยู่", "It was not running in the background"));
  }
  const conf = load()[root];
  if (!conf) throw new Error(say(`ยังไม่ได้จับคู่ ${root} กับเว็บ ขอคำสั่งจับคู่จากหน้า "สิทธิ์และเครื่อง"`, `${root} is not paired yet. Get the command from Access and machines`));
  // กุญแจใหม่ใช้ได้เมื่อเปิดใหม่เท่านั้น
  if (cmd === "on") return background(root, conf, script, startArgs(v), Boolean(v.url && v.code));
  if (cmd === "autofix") {
    if (sub !== "on" && sub !== "off") return console.log(say(`แก้ bug อัตโนมัติ: ${conf.autofix ? "เปิด" : "ปิด"}\nใช้ autofix on หรือ autofix off`, `Automatic bug fixing is ${conf.autofix ? "on" : "off"}\nUse autofix on or autofix off`));
    store(root, { ...conf, autofix: sub === "on" });
    return console.log(sub === "on"
      ? say(`เปิดแล้ว ${root} จะถูกใช้แก้ bug เอง ควรเป็นโฟลเดอร์ clone แยก ที่ไม่มีสิทธิ์เข้า prd เปิด claude ในโฟลเดอร์นี้หนึ่งครั้งแล้วกดเชื่อถือ และต้องเปิดสวิตช์บนหน้า "ปัญหาจากระบบ" ด้วย`, `On. ${root} will be used to fix bugs by itself. Use a separate clone with no access to production, open claude in it once and trust the folder, and also turn it on on the Problems page`)
      : say("ปิดแล้ว งานที่เริ่มไปแล้วยังทำต่อจนจบเทิร์น", "Off. A fix already running finishes its turn"));
  }
  if (cmd === "status") return showStatus(root, conf);
  if (cmd === "sync") { if (!await runSync(root, conf)) process.exitCode = 1; return; }
  if (cmd === "update") {
    if (!script.endsWith(".mjs")) throw new Error(say("อัปเดตได้เฉพาะไฟล์ awflow.mjs ที่ดาวน์โหลดจากเว็บ", "Only the awflow.mjs file downloaded from the web can be updated"));
    if (!await runUpdate(script, conf)) return console.log(say("เป็นรุ่นล่าสุดอยู่แล้ว", "Already the newest version"));
    return console.log(otherConnectors(root).some((p) => !p.background) ? say("อัปเดตแล้ว ปิดตัวเชื่อมในเทอร์มินัลแล้วเปิดใหม่เพื่อใช้รุ่นใหม่", "Updated. Stop the connector in the terminal and start it again to use it") : say("อัปเดตแล้ว ตัวที่ทำงานเบื้องหลังจะเปลี่ยนเป็นรุ่นใหม่เองเมื่อ agent ว่าง", "Updated. The one in the background changes over by itself when the agent is free"));
  }
  if (cmd === "plan") return runPlan(root, conf);
  if (cmd === "context") { if ((await runContext(root, conf)).some((r) => r.problem)) process.exitCode = 1; return; }
  if (cmd === "templates") return runTemplates(root, conf, v.out, Boolean(v.replace));
  const others = otherConnectors(root), inBackground = others.some((p) => p.background);
  if (inBackground && !v.background) return console.log(say("ตัวเชื่อมทำงานเบื้องหลังอยู่แล้ว ไม่ต้องเปิดเทอร์มินัลทิ้งไว้", "The connector already runs in the background. No need to keep a terminal open"));
  if (others.length) throw new Error(say(`มีตัวเชื่อมของโฟลเดอร์นี้เปิดอยู่แล้ว (โปรเซส ${others[0].pid})`, `A connector for this folder is already running (process ${others[0].pid})`));
  if (v.background) trimLog(confDir, root);
  const note = (ok: boolean, problem?: string) => { if (v.background) saveContact(confDir, root, { ok, busy: runner.busy, ...(problem ? { problem } : {}) }); };
  const args = v["claude-args"]?.split(/\s+/).filter(Boolean) ?? ["--permission-mode", "acceptEdits"], codexArgs = v["codex-args"]?.split(/\s+/).filter(Boolean) ?? ["--sandbox", "workspace-write"];
  const log = (s: string) => console.log(`${new Date().toLocaleTimeString("th-TH")} ${s}`);
  // ถาม remote ไม่เกินครึ่งนาทีครั้งต่อโฟลเดอร์ ตัวเชื่อมวนทุกไม่กี่วินาที
  const checked = new Map<string, { at: number; n: Promise<number> }>();
  const behindOne = (dir: string) => {
    const old = checked.get(dir);
    if (old && Date.now() - old.at < 30_000) return old.n;
    const n = behindUpstream(dir);
    checked.set(dir, { at: Date.now(), n });
    return n;
  };
  const runner = new Runner({
    // อ่านใหม่ทุกครั้ง สั่ง off แล้วมีผลทันทีโดยไม่ต้องเปิดตัวเชื่อมใหม่
    autofix: () => Boolean(load()[root]?.autofix),
    fix: async (job) => {
      const branch = await prepareBranch(root, job.id), before = new Set(await intents(root));
      const r = await resumeWithMessage(root, "", fixMessage(job), { command: process.env.AWFLOW_CLAUDE ?? "claude", args: [...args, ...NO_PUSH], timeoutMs: 60 * 60_000 });
      if ((await intents(root)).every((x) => before.has(x))) return { ok: false, text: say(`${branch}: agent ไม่ได้เปิดงานใน AI-DLC จึงไม่มีขั้นอนุมัติ ตรวจไฟล์ที่ค้างบน branch นี้ก่อนใช้ ${r.text}`, `${branch}: the agent did not open an AI-DLC work, so there are no approvals. Check the changed files on this branch before using them. ${r.text}`) };
      return { ok: r.ok, text: `${branch}: ${r.text}` };
    },
    fixed: async (id, r) => { await call(`${conf.url}/api/connector/issues/${id}`, r, conf.token); },
    behind: async (paths) => (await Promise.all([...new Set(paths.map((p) => path.resolve(root, p)))].map(behindOne))).reduce((a, b) => a + b, 0),
    root, build: connectorBuild(), log, busy: (s) => sessionBusy(s), open: chatOpen, notice: desktopNotice, noCommits: Boolean(v["no-commits"]),
    sync: (b: SyncRequest) => call<SyncResponse>(`${conf.url}/api/connector/sync`, b, conf.token),
    report: async (id: string, r: DeliveryReport) => { await call(`${conf.url}/api/connector/deliveries/${id}`, r, conf.token); },
    send: async (s, m) => {
      const agent = (await findChat(s))?.agent, timeoutMs = 60 * 60_000;
      if (agent === "codex") return resumeWithMessage(root, s, m, { agent, command: process.env.AWFLOW_CODEX ?? "codex", args: codexArgs, timeoutMs });
      if (agent === "hermes") return resumeWithMessage(root, s, m, { agent, command: process.env.AWFLOW_HERMES ?? "hermes", args: [], timeoutMs });
      if (agent === "zcode") {
        const z = zcodeCommand(Boolean(which("zcode")));
        return z ? resumeWithMessage(root, s, m, { agent, ...z, timeoutMs }) : { ok: false, text: say("ไม่พบ ZCode บนเครื่องนี้", "ZCode was not found on this machine") };
      }
      return resumeWithMessage(root, s, m, { command: process.env.AWFLOW_CLAUDE ?? "claude", args: load()[root]?.autofix ? [...args, ...NO_PUSH] : args, timeoutMs });
    },
  });
  let stop = false, updated = false;
  const build = connectorBuild();
  let wake = () => {};
  process.on("SIGINT", () => { stop = true; wake(); log(say("กำลังหยุด รอเทิร์นที่ค้างอยู่จบ", "Stopping after the current turn ends")); });
  process.on("SIGTERM", () => { stop = true; wake(); });
  log(say(`เริ่มติดตาม ${root}`, `Watching ${root}`));
  let bad = 0;
  while (!stop) {
    try {
      await runner.tick();
      if (bad) log(say("ติดต่อเว็บได้แล้ว", "Connected again"));
      bad = 0;
      note(true);
    } catch (e) {
      if ((e as { status?: number }).status === 401) {
        const gone = say("เครื่องนี้ถูกยกเลิกสิทธิ์ ต้องจับคู่ใหม่", "This machine was disconnected. Pair it again");
        note(false, gone);
        if (!v.background) throw new Error(gone);
        // จบแบบปกติ ระบบจะได้ไม่เปิดซ้ำวนไป
        log(gone); break;
      }
      note(false, say(`ติดต่อเว็บไม่ได้: ${(e as Error).message}`, `Cannot reach the server: ${(e as Error).message}`));
      if (bad++ === 0) log(say(`ติดต่อเว็บไม่ได้: ${(e as Error).message} จะลองใหม่เรื่อยๆ`, `Cannot reach the server: ${(e as Error).message}. Trying again`));
    }
    // เจ้าของเครื่องอัปเดตไฟล์แล้ว รอ agent ว่างก่อนจึงเปิดใหม่ จะได้ไม่ตัดงานกลางทาง
    if (v.background && build && !runner.busy && connectorBuild() !== build) { updated = true; break; }
    if (!stop) await new Promise<void>((r) => { const x = setTimeout(r, Math.min(60, Number(v.interval ?? 3) * Math.max(1, bad)) * 1000); wake = () => { clearTimeout(x); r(); }; });
  }
  await runner.idle();
  if (updated) { log(say("เปิดใหม่ด้วยรุ่นที่อัปเดต", "Restarting with the updated version")); process.exit(RESTART); }
}

type Values = { "claude-args"?: string; "codex-args"?: string; interval?: string; "no-commits"?: boolean };
const startArgs = (v: Values) => [
  ...(["claude-args", "codex-args", "interval"] as const).flatMap((k) => v[k] === undefined ? [] : [`--${k}=${v[k]}`]),
  ...(v["no-commits"] ? ["--no-commits"] : []),
];

async function background(root: string, conf: Conf, script: string, given: string[], restart: boolean) {
  // ไม่ใส่ตัวเลือกมาแปลว่าใช้ชุดเดิม คนที่เคยปิดการส่ง commit จะได้ไม่ถูกเปิดกลับเงียบๆ
  const args = given.length ? given : conf.args ?? [];
  store(root, { ...conf, args });
  try { for (const f of writeSkill(root)) console.log(say(`เขียน ${f} แล้ว agent ดูแล awflow แทนคุณได้ในแชตใหม่`, `Wrote ${f}. The agent can look after awflow for you in new chats`)); }
  catch (e) { console.log(`✗ ${(e as Error).message}`); }
  const problem = await turnOn({ root, home: confDir, script, args, restart });
  if (args.length) console.log(say(`ใช้ตัวเลือก: ${args.join(" ")}`, `Options in use: ${args.join(" ")}`));
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) console.log(say("เครื่องนี้ตั้งกุญแจ Claude ไว้ในตัวแปรของเทอร์มินัล ตัวเชื่อมเบื้องหลังไม่เห็นค่านั้น ให้รัน claude แล้ว /login หนึ่งครั้ง", "Claude's key is set in this terminal's variables, which the background connector cannot see. Run claude and /login once"));
  if (problem) {
    if (/not permitted|EPERM|EACCES/i.test(problem)) console.log(say("macOS อาจถามว่าให้ node เข้าโฟลเดอร์นี้ไหม ให้เจ้าของเครื่องกดอนุญาต", "macOS may ask whether node can use this folder. The machine owner chooses Allow"));
    throw new Error(say(`เปิดไว้แล้วแต่ยังติดต่อเว็บไม่ได้ จะลองต่อเองเรื่อยๆ: ${problem}`, `It is on but has not reached the web yet, and keeps trying: ${problem}`));
  }
  console.log(say(`ตัวเชื่อมทำงานเบื้องหลังแล้วและติดต่อ ${conf.url} ได้ ปิดเทอร์มินัลได้เลย จะเปิดเองทุกครั้งที่เข้าเครื่อง หยุดด้วยคำสั่ง off`, `The connector runs in the background and has reached ${conf.url}. You can close this terminal. It starts by itself at every login. Stop it with off`));
}

function showStatus(root: string, conf: Conf) {
  const on = isOn(root), open = otherConnectors(root), c = readContact(confDir, root);
  console.log(say(`จับคู่กับ ${conf.url} ในชื่อ ${conf.name}`, `Paired with ${conf.url} as ${conf.name}`));
  if (!open.length) { process.exitCode = 1; console.log(on ? say(`ตั้งให้ทำงานเบื้องหลังไว้ แต่ตอนนี้ไม่ได้ทำงาน${c?.problem ? `: ${c.problem}` : ""} ลองคำสั่ง on ดู log ที่ ${logFile(confDir, root)}`, `Set to run in the background, but not running now${c?.problem ? `: ${c.problem}` : ""}. Try on. The log is ${logFile(confDir, root)}`) : say("ไม่ได้ทำงานอยู่ เปิดด้วยคำสั่ง on", "Not running. Start it with on")); return; }
  if (!open.some((p) => p.background)) return console.log(say("ทำงานอยู่ในเทอร์มินัลที่เปิดไว้", "Running in an open terminal"));
  if (c?.ok) return console.log(say(`ทำงานเบื้องหลังอยู่ ติดต่อเว็บล่าสุด ${Math.round((Date.now() - c.at) / 1000)} วินาทีก่อน${c.busy ? " agent กำลังทำงานที่เว็บส่งไป" : ""}`, `Running in the background. Last contact ${Math.round((Date.now() - c.at) / 1000)} seconds ago${c.busy ? ". The agent is working on something the web sent" : ""}`));
  process.exitCode = 1;
  console.log(say(`ทำงานเบื้องหลังอยู่ แต่${c?.problem ?? "ยังไม่ได้ติดต่อเว็บ"}`, `Running in the background, but: ${c?.problem ?? "no contact yet"}`));
}
main().catch((e) => { console.error((e as Error).message); process.exit(1); });
