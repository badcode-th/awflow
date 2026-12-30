"use client";
import { Cmd } from "@/components/connector-help";
import { AIDLC_INSTALL } from "@/lib/agent-ask";
import { t } from "@/lib/i18n";

export type Agent = "claude" | "codex";
export const AGENTS = {
  claude: { name: "Claude Code", command: "claude", start: "/aidlc", install: "https://code.claude.com/docs/en/setup" },
  codex: { name: "Codex", command: "codex", start: "$aidlc", install: "https://developers.openai.com/codex/cli" },
} as const;

export const Steps = ({ children }: { children: React.ReactNode }) => <ol className="grid min-w-0 list-decimal gap-5 pl-5">{children}</ol>;

/** สิ่งที่คนต้องทำเองก่อน agent จะทำที่เหลือได้ */
export function AgentOpen({ agent }: { agent: Agent }) {
  const a = AGENTS[agent];
  return <Steps>
    <li>{t(`ติดตั้ง ${a.name} และเข้าสู่ระบบ`, `Install ${a.name} and sign in`)} <a className="underline underline-offset-3" href={a.install} target="_blank" rel="noreferrer">{t("วิธีติดตั้ง", "How to install")}</a></li>
    <li>{t(`เปิด ${a.name} ในโฟลเดอร์โปรเจกต์`, `Open ${a.name} in the project folder`)}</li>
    <li>{agent === "claude" ? t("กดยอมรับ trust เมื่อถูกถาม ไม่อย่างนั้นงานจะหยุดกลางทาง", "Accept the trust prompt when asked. Otherwise work stops halfway") : t("เลือก Trust all and continue เมื่อถูกถาม ไม่อย่างนั้น AI-DLC จะไม่เริ่ม", "Choose Trust all and continue when asked. Otherwise AI-DLC does not start")}</li>
  </Steps>;
}

/** คำสั่งเตรียมเครื่อง ใช้ทั้งหน้าเพิ่มเครื่องและคู่มือ จะได้ตรงกันเสมอ */
export function AgentSetup({ agent }: { agent: Agent }) {
  const a = AGENTS[agent];
  return <>
    <p>{t("ทำในเทอร์มินัลของเครื่องที่จะเพิ่ม ใช้ได้กับ macOS, Linux และ WSL ข้อไหนทำแล้วให้ข้าม", "Do this in a terminal on the machine you are adding. Works on macOS, Linux and WSL. Skip what is already done")}</p>
    <Steps>
      <li>{t(`ดูว่ามี Node.js 22 ขึ้นไป และ ${a.name} แล้ว`, `Check for Node.js 22 or newer, and ${a.name}`)}<Cmd text={`node -v && ${a.command} --version`} />
        <p className="mt-1 text-[15px] text-muted-foreground">{t("ถ้ายังไม่มี", "If missing:")} <a className="underline underline-offset-3" href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">{t("ติดตั้ง Node.js", "install Node.js")}</a> <a className="ml-3 underline underline-offset-3" href={a.install} target="_blank" rel="noreferrer">{t(`ติดตั้ง ${a.name}`, `install ${a.name}`)}</a></p></li>
      <li>{t("ติดตั้ง AI-DLC ครั้งเดียวต่อเครื่อง", "Install AI-DLC, once per machine")}<Cmd text={AIDLC_INSTALL} />
        <p className="mt-1 text-[15px] text-muted-foreground">{t("ถ้าตัวติดตั้งบอกให้รันคำสั่ง export PATH ให้รันตามนั้นด้วย", "If the installer prints an export PATH line, run it too")}</p></li>
      <li>{t("ไปที่โฟลเดอร์โปรเจกต์ แล้วเปิดใช้ Git ถ้าเป็น Git อยู่แล้วคำสั่งนี้จะไม่เปลี่ยนอะไร", "Go to the project folder and turn on Git. If it already uses Git, this changes nothing")}<Cmd text="git rev-parse --is-inside-work-tree || git init" />
        <p className="mt-1 text-[15px] text-muted-foreground">{agent === "codex" ? t("Codex ต้องใช้ Git ไม่อย่างนั้น AI-DLC จะไม่ทำงาน", "Codex needs Git. Without it AI-DLC does not run") : t("Claude Code ไม่บังคับ แต่ถ้าไม่มี Git เว็บจะไม่แสดง commit ของงาน", "Claude Code works without it, but awflow then cannot show the commits for the work")}</p></li>
      <li>{t("ใส่ AI-DLC ลงโปรเจกต์ จะได้โฟลเดอร์ aidlc/", "Set up AI-DLC in the project. This creates the aidlc/ folder")}<Cmd text={`aidlc config --harness ${agent} && aidlc doctor`} />
        <p className="mt-1 text-[15px] text-muted-foreground">{t("ดูไฟล์ใหม่ด้วย git status แล้ว commit ไฟล์ของ AI-DLC ให้ทีมใช้ชุดเดียวกัน", "See the new files with git status, then commit the AI-DLC ones so the team shares the same setup")}</p></li>
      <li>{agent === "claude" ? t("เปิด Claude Code ในโฟลเดอร์นั้นหนึ่งครั้ง แล้วกดยอมรับ trust ไม่อย่างนั้นงานจะหยุดกลางทาง", "Open Claude Code in that folder once and accept the trust prompt. Otherwise work stops halfway")
        : t("เปิด Codex ในโฟลเดอร์นั้นหนึ่งครั้ง แล้วเลือก Trust all and continue ไม่อย่างนั้น AI-DLC จะไม่เริ่ม", "Open Codex in that folder once and choose Trust all and continue. Otherwise AI-DLC does not start")}<Cmd text={a.command} /></li>
    </Steps>
  </>;
}
