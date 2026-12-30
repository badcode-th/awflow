import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { findInstallations, loadStageDefs, RootFs } from "../../reader/src/index";
import { installedStages, PLAN_FILE, PLAN_SCOPE, renderPlan } from "./plan-file";
import type { InstalledStage } from "./protocol";
import { say } from "./say";
import { makeDirectory, rejectSymlinkPath, type StoredPairing } from "./templates";

/** ยังไม่มีใครเลือกขั้นบนเว็บ ไม่ใช่ความผิดพลาด */
export class NoPlan extends Error {}

async function download(url: string, token: string): Promise<string[]> {
  const response = await fetch(`${url.replace(/\/$/, "")}/api/connector/plan`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) });
  const data = await response.json().catch(() => ({})) as { on?: unknown; error?: string };
  if (!response.ok) throw new Error(data.error ?? say(`เว็บตอบ ${response.status}`, `The server answered ${response.status}`));
  if (data.on === null) throw new NoPlan(say("ยังไม่ได้ตั้งขั้นบนเว็บ เปิดหน้า สิทธิ์และเครื่อง แล้วเลือก ขั้นตอนงาน", "No stages are set yet. Open Access and machines, then Stages"));
  if (!Array.isArray(data.on) || !data.on.every((s) => typeof s === "string")) throw new Error(say("ข้อมูลขั้นจากเว็บไม่ถูกต้อง", "The server returned invalid stages"));
  return data.on;
}

function save(file: string, text: string) {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, text, { flag: "wx" });
  renameSync(temp, file);
}

/** เขียนไฟล์แผนไฟล์เดียว แล้วให้ AI-DLC รับแผนด้วยคำสั่งของมันเอง ถ้าไม่ผ่านจะคืนไฟล์เดิม */
export async function runPlan(root: string, pairing: StoredPairing) {
  const project = realpathSync(path.resolve(root)), fs = new RootFs(project);
  if (!existsSync(path.join(project, "aidlc"))) throw new Error(say(`ไม่พบโฟลเดอร์ aidlc/ ใน ${project}`, `No aidlc/ folder in ${project}`));
  const wanted = await download(pairing.url, pairing.token);
  const tools = (await findInstallations(fs)).map((i) => i.harnessDir).filter((dir) => existsSync(path.join(project, dir, "tools/aidlc-graph.ts")));
  if (!tools.length) throw new Error(say("ไม่พบ AI-DLC ที่ติดตั้งในโปรเจกต์นี้", "AI-DLC is not installed in this project"));
  const stages = new Map<string, InstalledStage>();
  for (const dir of tools) for (const s of installedStages((await loadStageDefs(fs, dir)).defs)) stages.set(s.slug, s);
  const missing = wanted.filter((s) => !stages.has(s)), on = wanted.filter((s) => stages.has(s));
  if (!on.length) throw new Error(say("ขั้นที่เปิดบนเว็บไม่มีในโปรเจกต์นี้เลย", "None of the stages turned on are installed in this project"));

  const file = path.join(project, PLAN_FILE);
  rejectSymlinkPath(file);
  makeDirectory(path.dirname(file));
  const before = existsSync(file) ? readFileSync(file, "utf8") : null, text = renderPlan([...stages.values()], on, before);
  const compile = (dir: string) => execFileSync("bun", [`${dir}/tools/aidlc-graph.ts`, "compile"], { cwd: project, encoding: "utf8", stdio: "pipe", timeout: 120_000 });
  if (text !== before) save(file, text);
  try {
    tools.forEach(compile);
  } catch (e) {
    const error = e as NodeJS.ErrnoException & { stderr?: string };
    if (before === null) rmSync(file, { force: true }); else if (text !== before) save(file, before);
    try { tools.forEach(compile); } catch { /* ข้อผิดพลาดแรกคือสาเหตุจริง */ }
    throw new Error(error.code === "ENOENT" ? say("ไม่พบคำสั่ง bun ซึ่ง AI-DLC ต้องใช้", "The bun command AI-DLC needs was not found") : say(`AI-DLC ไม่รับแผนนี้ คืนไฟล์เดิมแล้ว: ${(error.stderr || error.message).trim()}`, `AI-DLC refused this plan, so the previous file was put back: ${(error.stderr || error.message).trim()}`));
  }
  if (missing.length) console.log(say(`ไม่มีในโปรเจกต์นี้ จึงข้าม: ${missing.join(", ")}`, `Not installed here, so left out: ${missing.join(", ")}`));
  console.log(say(`ใช้แผนล่าสุดแล้ว เปิด ${on.length} ขั้น: ${on.join(", ")}`, `The latest plan is in place, ${on.length} stages on: ${on.join(", ")}`));
  console.log(say(`commit ${PLAN_FILE} และ ${tools.join(", ")} เพื่อให้ทีมใช้แผนเดียวกัน`, `Commit ${PLAN_FILE} and ${tools.join(", ")} so the team uses the same plan`));
  console.log(say(`เริ่มงานใหม่ด้วย: /aidlc --scope ${PLAN_SCOPE} "สิ่งที่อยากทำ"`, `Start new work with: /aidlc --scope ${PLAN_SCOPE} "what you want"`));
  return { on, missing };
}
