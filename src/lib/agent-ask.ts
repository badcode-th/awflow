import { t } from "@/lib/i18n";

export const CONNECTOR = "~/.awflow/awflow.mjs";
export const AIDLC_INSTALL = "curl -fsSL https://github.com/awslabs/aidlc-workflows/releases/latest/download/install.sh | sh";
type AgentInfo = { name: string; command: string; install: string };

/** กติกาทีมที่ให้ agent จดลงโปรเจกต์ ตัวเชื่อมกันได้แค่ตอนส่งข้อความ กติกานี้คุมตอน agent ทำงานเอง */
const teamRules = () => t(`เพิ่มกติกานี้ใน AGENTS.md ของโปรเจกต์ (มีอยู่แล้วไม่ต้องเพิ่มซ้ำ ห้ามลบของเดิม) ถ้าใช้ Claude Code ให้ CLAUDE.md มีบรรทัด @AGENTS.md ด้วย:
## กติกาทีม (awflow)
- หนึ่งงานมีคนขับคนเดียว
- ก่อนเริ่ม และเมื่อได้รับผลอนุมัติหรือคำตอบ ให้ git fetch ก่อน ถ้าตามหลัง remote ให้หยุดแล้วบอกคน ห้าม pull, merge หรือ rebase เอง
- จบแต่ละขั้น ให้เตือนคนให้ commit และ push ห้าม push โดยไม่ได้รับคำสั่ง`, `Add these rules to the project's AGENTS.md (skip if already there, keep what is there). With Claude Code, also make sure CLAUDE.md has the line @AGENTS.md:
## Team rules (awflow)
- One person drives one piece of work
- Before starting, and when an approval or answer arrives, run git fetch first. If behind the remote, stop and tell the person. Never pull, merge or rebase yourself
- At the end of each stage, remind the person to commit and push. Never push unless told to`);

const plain = () => t("ทำเองทั้งหมด ไม่ต้องให้ฉันพิมพ์คำสั่ง แล้วสรุปผลเป็นภาษาง่ายๆ", "Do it all yourself, without asking me to type commands, then tell me the result in plain words");
export const connectCommand = (url: string, code: string) => `curl -fsSL ${url}/connector.mjs --create-dirs -o ${CONNECTOR} && node ${CONNECTOR} on --url ${url} --code ${code}`;
export const updateCommand = (url: string) => `curl -fsSL ${url}/connector.mjs --create-dirs -o ${CONNECTOR} && node ${CONNECTOR} on`;

/** ข้อความเดียวที่วางในแชตแล้ว agent ตั้งค่าให้จนจบ มีคำสั่งครบในตัว จึงใช้ได้แม้ agent ยังไม่รู้จัก awflow */
export const askConnect = (url: string, code: string, a: AgentInfo, harness: string) => t(`ช่วยเชื่อมโปรเจกต์ในโฟลเดอร์นี้กับ awflow ที่ ${url} ฉันเป็นเจ้าของเครื่องนี้ ${plain()}

ทำตามลำดับ ข้อไหนเสร็จแล้วให้ข้าม
1. ตรวจว่ามี Node.js 22 ขึ้นไป และคำสั่ง ${a.command} ถ้าไม่มีให้ติดตั้งตาม https://nodejs.org/en/download และ ${a.install}
2. ถ้าโฟลเดอร์นี้ยังไม่ใช้ Git ให้รัน git init
3. ถ้ายังไม่มีโฟลเดอร์ aidlc/ ให้ติดตั้ง AI-DLC ด้วย ${AIDLC_INSTALL} แล้วรัน aidlc config --harness ${harness} && aidlc doctor
4. เชื่อมเครื่องและให้ทำงานเบื้องหลัง รหัสใช้ได้ครั้งเดียวใน 10 นาที: ${connectCommand(url, code)}
5. ดึงของที่ทีมตั้งไว้: node ${CONNECTOR} sync
6. ${teamRules()}

ถ้ารหัสหมดอายุ ให้บอกฉันกดขอข้อความใหม่จากหน้าเว็บ`, `Connect the project in this folder to awflow at ${url}. This is my machine. ${plain()}.

Work in this order and skip what is already done.
1. Check for Node.js 22 or newer and the ${a.command} command. If missing, install them from https://nodejs.org/en/download and ${a.install}
2. If this folder does not use Git yet, run git init
3. If there is no aidlc/ folder, install AI-DLC with ${AIDLC_INSTALL} and then run aidlc config --harness ${harness} && aidlc doctor
4. Connect the machine and keep it running in the background. The code works once, for 10 minutes: ${connectCommand(url, code)}
5. Get what the team has set up: node ${CONNECTOR} sync
6. ${teamRules()}

If the code has expired, tell me to get a new message from the web page`);

export const askSync = () => t(`ดึงของล่าสุดจาก awflow ลงโปรเจกต์นี้ด้วย node ${CONNECTOR} sync ${plain()}`, `Get the latest from awflow into this project with node ${CONNECTOR} sync. ${plain()}`);
export const askUpdate = (url: string) => t(`อัปเดตตัวเชื่อม awflow และให้ทำงานเบื้องหลัง รันในโฟลเดอร์โปรเจกต์นี้: ${updateCommand(url)} แล้วรัน node ${CONNECTOR} sync ${plain()}
${teamRules()}`, `Update the awflow connector and keep it running in the background. Run this in this project folder: ${updateCommand(url)} and then node ${CONNECTOR} sync. ${plain()}
${teamRules()}`);
export const askCheck = () => t(`เช็กว่าตัวเชื่อม awflow ทำงานอยู่ไหมด้วย node ${CONNECTOR} status ถ้าไม่ทำงานให้เปิดด้วย node ${CONNECTOR} on ${plain()}`, `Check whether the awflow connector works with node ${CONNECTOR} status. If not, turn it on with node ${CONNECTOR} on. ${plain()}`);
export const askStop = () => t(`หยุดตัวเชื่อม awflow ของโปรเจกต์นี้ด้วย node ${CONNECTOR} off`, `Stop the awflow connector for this project with node ${CONNECTOR} off`);
