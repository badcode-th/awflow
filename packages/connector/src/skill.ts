/** บอก agent ในโปรเจกต์ว่าสั่ง awflow แทนคนได้อย่างไร คนจะได้พูดเป็นภาษาปกติ */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { say } from "./say";
import { makeDirectory, rejectSymlinkPath } from "./templates";

const MARK = "<!-- written by awflow, changes here are overwritten -->", RUN = "node ~/.awflow/awflow.mjs";
export const SKILL_FILES = { claude: ".claude/skills/awflow/SKILL.md", codex: ".agents/skills/awflow/SKILL.md" };
// ไม่ใส่ allowed-tools เจ้าของเครื่องต้องเป็นคนอนุญาตคำสั่งเองเสมอ
export const SKILL = `---
name: awflow
description: Looks after the awflow connector so the person never needs a terminal. Use before starting new AI-DLC work, and when the person asks to get the latest from awflow or the web (stages, plan, reference repos, document templates), to update awflow, or to check, turn on or turn off the connector. Thai examples: ดึงของล่าสุดจากเว็บ, อัปเดต awflow, เช็กตัวเชื่อม, หยุดตัวเชื่อม.
---
${MARK}

# awflow

Run these from the project root yourself. The person may be a BA or PM: do not ask them to type commands, and report the result in plain words in their language.

| The person wants | Run |
| --- | --- |
| The latest stages, reference repos and templates, or to start new work | \`${RUN} sync\` |
| To update awflow | \`${RUN} update\`, then \`${RUN} sync\` |
| To know if it works | \`${RUN} status\` |
| It to run by itself in the background | \`${RUN} on\` |
| It to stop | \`${RUN} off\` |

- If \`sync\` says one part failed, say which part and why, then carry on with the rest.
- When \`sync\` prints a line for starting new work, use that line for new AI-DLC work.
- When \`sync\` says a newer connector exists, ask the person before running \`update\`.
- When \`sync\` prints a copy command for templates, ask the person before copying, because it changes the team's AI-DLC files.
- Run \`off\` only when the person asks. Approvals from the web then wait until it is on again.
- If \`~/.awflow/awflow.mjs\` is missing or the folder is not paired, tell the person to open awflow, go to Access and machines, choose Add machine, and paste the message it gives them here.
- Never approve or answer an AI-DLC gate for the person, and never read or print \`~/.awflow/machines.json\`. It holds this machine's key.
`;

export function writeSkill(root: string): string[] {
  const written: string[] = [];
  for (const [agent, name] of Object.entries(SKILL_FILES)) {
    // Codex และ ZCode อ่านจาก .agents/skills เหมือนกัน
    if (agent === "codex" && !existsSync(path.join(root, ".codex")) && !existsSync(path.join(root, ".zcode"))) continue;
    const file = path.join(root, name);
    rejectSymlinkPath(file);
    const before = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (before === SKILL) continue;
    if (before !== null && !before.includes(MARK)) throw new Error(say(`${name} ไม่ใช่ไฟล์ของ awflow จึงไม่เขียนทับ`, `${name} was not written by awflow, so it was left alone`));
    makeDirectory(path.dirname(file));
    writeFileSync(file, SKILL);
    written.push(name);
  }
  return written;
}
