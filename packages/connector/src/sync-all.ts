/** ดึงทุกอย่างที่ทีมตั้งบนเว็บลงโปรเจกต์ในคำสั่งเดียว ส่วนไหนพลาดไม่ทำให้ส่วนอื่นหยุด */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connectorBuild } from "./build";
import { runContext } from "./context";
import { NoPlan, runPlan } from "./plan";
import { say } from "./say";
import { writeSkill } from "./skill";
import { runTemplates, type StoredPairing } from "./templates";

async function newest(url: string) {
  const res = await fetch(`${url}/connector.mjs`, { redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(say(`เว็บตอบ ${res.status}`, `The server answered ${res.status}`));
  const code = Buffer.from(await res.arrayBuffer());
  return { code, build: createHash("sha256").update(code).digest("hex").slice(0, 12) };
}

export async function runSync(root: string, pairing: StoredPairing): Promise<boolean> {
  let ok = true;
  const part = async (title: string, fn: () => unknown) => {
    console.log(`\n# ${title}`);
    try { if (await fn() === false) ok = false; }
    catch (e) { if (e instanceof NoPlan) return console.log(e.message); ok = false; console.log(`✗ ${(e as Error).message}`); }
  };
  await part(say("ขั้นตอนงาน", "Stages"), () => runPlan(root, pairing));
  await part(say("Repo อ้างอิง", "Reference repos"), async () => !(await runContext(root, pairing)).some((r) => r.problem));
  await part(say("แม่แบบเอกสาร", "Document templates"), () => runTemplates(root, pairing, undefined, false));
  await part("awflow", async () => {
    for (const f of writeSkill(realpathSync(root))) console.log(say(`เขียน ${f} แล้ว agent ใช้ได้ในแชตใหม่`, `Wrote ${f}. The agent can use it in new chats`));
    const mine = connectorBuild();
    console.log(mine && (await newest(pairing.url)).build !== mine ? say("มีตัวเชื่อมรุ่นใหม่ ถามเจ้าของเครื่องก่อน แล้วรัน: node ~/.awflow/awflow.mjs update", "A newer connector exists. Ask the machine owner, then run: node ~/.awflow/awflow.mjs update") : say("ตัวเชื่อมเป็นรุ่นล่าสุด", "The connector is up to date"));
  });
  return ok;
}

/** เปลี่ยนไฟล์ตัวเชื่อมเมื่อเจ้าของเครื่องสั่งเท่านั้น ตรวจว่าไฟล์ครบก่อนแล้วจึงสลับ */
export async function runUpdate(script: string, pairing: StoredPairing): Promise<boolean> {
  const { code, build } = await newest(pairing.url);
  if (build === connectorBuild()) return false;
  const temp = `${script}.${process.pid}.mjs`;
  try {
    writeFileSync(temp, code, { mode: 0o600 });
    if (!code.includes("awflow")) throw new Error(say("ไฟล์จากเว็บไม่ใช่ตัวเชื่อม", "The file from the web is not the connector"));
    try { execFileSync(process.execPath, ["--check", temp], { stdio: "pipe", timeout: 60_000 }); } catch { throw new Error(say("ไฟล์จากเว็บไม่สมบูรณ์ ยังใช้ตัวเดิม", "The file from the web is damaged. The current one was kept")); }
    renameSync(temp, script);
  } finally { rmSync(temp, { force: true }); }
  return true;
}
