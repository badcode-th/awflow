"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AGENTS, AgentOpen, AgentSetup, Steps, type Agent } from "@/components/agent-setup";
import { Choose, Head, PageHead, Panel } from "@/components/bits";
import { AskAgent, Cmd, CONNECTOR } from "@/components/connector-help";
import { useMe } from "@/components/first-run";
import { Tabs, useTab, useUrl } from "@/components/paged";
import { useProject } from "@/components/shell";
import { askCheck, askStop, askSync, askUpdate, updateCommand } from "@/lib/agent-ask";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { effectiveRequirements, requirementsFor, sayRule, stageName } from "@/lib/stages";
import type { ProjectItem } from "@/lib/types";

const TABS = [["start", t("เริ่มที่นี่", "Start here")], ["approve", t("ผู้อนุมัติ", "Approvers")], ["machine", t("เจ้าของเครื่อง", "Machine owners")], ["project", t("ผู้ดูแลโปรเจกต์", "Project admins")], ["rules", t("ตั้งกฎ", "Rules")], ["system", t("ผู้ดูแลระบบ", "System admins")], ["commands", t("คำสั่ง", "Commands")], ["fix", t("แก้ปัญหา", "Fix a problem")]] as const;

/** คู่มือแยกตามบทบาท เขียนจากสิ่งที่ระบบทำจริง แก้พฤติกรรมเมื่อไรให้แก้หน้านี้ด้วย */
export default function Page() {
  const [tab, setTab] = useTab(TABS.map(([k]) => k));
  return <>
    <PageHead title={t("คู่มือ", "Guide")} />
    <Tabs label={t("บทบาท", "Role")} value={tab} onChange={setTab} tabs={TABS} />
    <div className="grid max-w-2xl min-w-0 gap-10">
      {tab === "start" ? <Start /> : tab === "approve" ? <Approve /> : tab === "machine" ? <Machine /> : tab === "project" ? <Project /> : tab === "rules" ? <Rules /> : tab === "system" ? <System /> : tab === "commands" ? <Commands /> : <Fix />}
    </div>
  </>;
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => <Panel><Head title={title} /><div className="grid min-w-0 gap-4 pt-4">{children}</div></Panel>;
const List = ({ children }: { children: React.ReactNode }) => <ul className="grid min-w-0 list-disc gap-2 pl-5">{children}</ul>;
/** คำกับความหมาย ใช้กับสถานะ ปุ่ม และอาการ */
const Terms = ({ items }: { items: readonly (readonly [string, React.ReactNode])[] }) => <dl>{items.map(([name, text]) => <div key={name} className="border-b py-3 first:pt-0"><dt className="font-medium">{name}</dt><dd className="min-w-0">{text}</dd></div>)}</dl>;
/** ลิงก์เฉพาะหน้าที่คนนี้เปิดได้ นอกนั้นเป็นชื่อหน้าธรรมดา */
const Go = ({ to, children }: { to: string | null; children: React.ReactNode }) => to ? <Link href={to} className="underline underline-offset-3">{children}</Link> : <span className="font-medium">{children}</span>;

function usePlaces() {
  const me = useMe().data, { project } = useProject();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const mine = (projects.data ?? []).filter((p) => p.isAdmin), p = mine.find((x) => x.id === project) ?? mine.find((x) => !x.demo) ?? mine[0];
  return { settings: (tab?: string) => p ? `/settings/${p.id}${tab ? `?tab=${tab}` : ""}` : null, addMachine: p && !p.demo ? `/settings/${p.id}/machine` : null, status: p ? "/" : null, system: (path: string) => me?.isAdmin ? path : null, audit: me?.isAdmin || me?.isAuditor ? "/audit" : null };
}
const Access = ({ to }: { to: string | null }) => <Go to={to}>{t("ตั้งค่าโปรเจกต์", "Project settings")}</Go>;

function Start() {
  return <>
    <Part title={t("งานเดินอย่างไร", "How work moves")}>
      <Steps>
        <li>{t("dev เริ่มงานในแชตของ agent บนเครื่องตัวเอง ไม่ได้เริ่มจากเว็บ", "A developer starts work in the agent's chat on their own machine, not on the web")}</li>
        <li>{t("ตัวเชื่อมบนเครื่องนั้นส่งสถานะและเอกสารขึ้นเว็บทุก 3 วินาที", "The connector on that machine sends progress and documents to the web every 3 seconds")}</li>
        <li>{t("เมื่อถึงขั้นที่ต้องอนุมัติ เรื่องจะขึ้นใน", "When a stage needs approval it appears in")} <Go to="/">{t("งานของฉัน", "My work")}</Go></li>
        <li>{t("ผู้อนุมัติอ่านแล้วกดอนุมัติ หรือขอแก้ไข", "Approvers read it, then approve or request changes")}</li>
        <li>{t("ผลเข้าแชตเดิม แล้ว agent ทำต่อเอง", "The result goes into the same chat and the agent continues")}</li>
      </Steps>
    </Part>
    <Part title={t("ใครทำอะไร", "Who does what")}>
      <Terms items={[
        [t("ผู้อนุมัติ", "Approver"), t("มีบทบาทในโปรเจกต์ เช่น PO, BA, UX, Tech Lead, QA กดได้เฉพาะขั้นที่บทบาทของตัวเองดูแล", "Has a role in the project, such as PO, BA, UX, Tech Lead or QA, and decides only the stages for that role")],
        [t("เจ้าของเครื่อง", "Machine owner"), t("คนที่ agent ทำงานบนเครื่องของเขา นับเป็นเจ้าของงานด้วย", "The person whose machine the agent runs on. They also count as the owner of the work")],
        [t("ผู้ดูแลโปรเจกต์", "Project admin"), t("เพิ่มคน เพิ่มเครื่อง เปิดปิดขั้น และตั้งผู้อนุมัติ ถ้าไม่มีบทบาทจะอนุมัติไม่ได้", "Adds people and machines, turns stages on or off and sets approvers. Cannot approve without a role")],
        [t("ผู้ดูแลระบบ", "System admin"), t("สร้างบัญชี เพิ่มโปรเจกต์ และตั้งกฎกลาง", "Creates accounts, adds projects and sets organisation rules")],
        [t("ผู้ตรวจสอบ", "Auditor"), t("ดูได้ทุกโปรเจกต์และบันทึกตรวจสอบ แต่กดอะไรไม่ได้", "Sees every project and the audit log, but cannot change anything")],
        [t("คนที่ไม่มีบทบาท", "Someone with no role"), t("อ่านได้อย่างเดียว ยกเว้นเป็นเจ้าของงาน จะตอบคำถามของ agent ในงานนั้นได้", "Can only read, except that the owner of the work can answer the agent's questions about it")],
      ]} />
    </Part>
    <Part title={t("หาของได้ที่ไหน", "Where to find things")}>
      <Terms items={[
        [t("งานของฉัน", "My work"), t("เรื่องที่รอคุณ และเรื่องที่รอคนอื่นหรือ agent", "What is waiting for you, and for others or the agent")],
        [t("โปรเจกต์", "Projects"), t("เปิดงานแต่ละงานเพื่อดูเอกสาร วงรอบ Unit ข้อกำหนด และบันทึก แท็บ Unit กับข้อกำหนดขึ้นเมื่องานมีข้อมูลนั้น", "Open a piece of work for its documents, loop, Units, requirements and log. The Units and Requirements tabs appear once the work has them")],
        [t("เอกสาร", "Documents"), t("อ่านและค้นไฟล์ Markdown ทั้งหมดใน aidlc/ อ่านได้อย่างเดียว ต้นฉบับอยู่บนเครื่องของ dev", "Read and search every Markdown file in aidlc/. Read-only: the originals stay on the developer's machine")],
        [t("ประวัติการอนุมัติ", "Approval history"), t("ใครกดอะไร กับฉบับไหน และ agent รับแล้วหรือยัง ดาวน์โหลดเป็น CSV ได้", "Who decided what, on which version, and whether the agent received it. Can be downloaded as CSV")],
        [t("รูปกระดิ่ง", "The bell"), t("เรื่องใหม่ที่คุณยังไม่ได้อ่าน กด ดูทั้งหมด เพื่อค้นหา กรอง หรือดูเรื่องเก่า เรื่องที่อ่านแล้วเก็บไว้ 90 วัน", "New things you have not read. Press See all to search, filter or look at older ones. Read ones are kept for 90 days")],
        [t("เมนูชื่อของคุณ", "The menu under your name"), t("เปลี่ยนภาษา ออกจากระบบ และเปิดบัญชีของฉันเพื่อเปลี่ยนรหัสผ่านหรือเปิดยืนยันตัวตนสองชั้น", "Change language, sign out, or open My account to change your password or turn on two-step sign-in")],
      ]} />
    </Part>
  </>;
}

function Approve() {
  return <>
    <Part title={t("อนุมัติหรือขอแก้ไข", "Approve or request changes")}>
      <Steps>
        <li>{t("เปิด", "Open")} <Go to="/">{t("งานของฉัน", "My work")}</Go> {t("แล้วเลือกเรื่องที่รอคุณ", "and pick an item waiting for you")}</li>
        <li>{t("ดูด้านบนว่าพร้อมส่งต่อหรือยัง ถ้ามีเรื่องที่ควรดูก่อน กดลิงก์ไปดูได้ ส่วนนี้ช่วยเตือนเท่านั้น คุณยังเป็นคนตัดสินใจ", "See at the top whether it is ready to hand over. Links lead to anything worth a look first. It only advises, the decision is yours")}</li>
        <li>{t("อ่านเอกสารให้ครบทุกไฟล์ ถ้าเคยขอแก้ หน้านี้แสดงส่วนที่เปลี่ยนให้ก่อน", "Read every document. If changes were requested before, what changed is shown first")}</li>
        <li>{t("ถ้าอยากให้แก้เฉพาะจุด กดรูปความเห็นข้างย่อหน้า แล้วบันทึกความเห็น", "To comment on one spot, press the comment icon beside the paragraph and save")}</li>
        <li>{t("กดอนุมัติ ถ้าผ่าน หรือกด ขอแก้ไข แล้วเขียนว่าอยากให้แก้อะไร", "Press Approve if it is right, or Request changes and say what should change")}</li>
      </Steps>
      <List>
        <li>{t("ความเห็นในเอกสารส่งให้ agent เฉพาะตอนกดขอแก้ไข ถ้ากดอนุมัติ ความเห็นจะไม่ถูกส่ง", "Comments reach the agent only when you request changes. If you approve, they are not sent")}</li>
        <li>{t("ขอแก้ไขส่งทันทีที่คนเดียวกด ส่วนการอนุมัติ ส่งเมื่อครบทุกฝ่ายที่ขั้นนั้นต้องการ", "One person's change request is sent at once. Approval is sent when every required group has approved")}</li>
        <li>{t("ถ้าเอกสารเปลี่ยนก่อนถึง agent ผลเดิมจะไม่นับ ต้องอ่านและกดใหม่", "If the documents change before the agent gets the result, it no longer counts. Read and decide again")}</li>
        <li>{t("ขั้นเขียนโค้ดมีเฉพาะเอกสารสรุป ให้ดูโค้ดใน merge request ก่อนกด", "For code stages only the summary is here. Read the code in the merge request first")}</li>
        <li>{t("ตามค่าเริ่มต้น เจ้าของงานอนุมัติงานตัวเองไม่ได้ และหนึ่งคนนับได้บทบาทเดียวต่อเรื่อง", "By default owners cannot approve their own work, and one person counts for one role per decision")}</li>
      </List>
    </Part>
    <Part title={t("ดูว่า agent ได้รับหรือยัง", "Check that the agent received it")}>
      <Terms items={[
        [t("อนุมัติแล้ว รอเครื่องออนไลน์", "Approved. Waiting for the machine"), t("กดสำเร็จแล้ว จะส่งเองเมื่อเครื่องกลับมา", "Your decision is saved and is sent when the machine is back")],
        [t("อนุมัติแล้ว รอเจ้าของเครื่อง", "Approved. Waiting for the machine owner"), t("เจ้าของเครื่องขอดูข้อความก่อน", "The machine owner wants to see the message first")],
        [t("ส่งเข้าแชตแล้ว รอ agent", "Sent to the chat. Waiting for the agent"), t("รอ AI-DLC บันทึกผล", "Waiting for AI-DLC to record it")],
        [t("agent รับไปทำต่อแล้ว", "The agent has it and is working"), t("AI-DLC บันทึกผลแล้ว ไม่ต้องทำอะไรต่อ", "AI-DLC recorded it. Nothing more to do")],
        [t("agent ยังไม่ได้รับการอนุมัติ", "The agent has not received the approval"), t("ส่งไม่สำเร็จ อ่านสาเหตุแล้วกด ส่งอีกครั้ง", "Sending failed. Read the reason, then press Send again")],
      ]} />
    </Part>
    <Part title={t("ตอบคำถามของ agent", "Answer the agent's questions")}>
      <p>{t("คำถามอยู่ในหน้าเดียวกัน ใต้หัวข้อ agent ถาม คนที่มีบทบาทในโปรเจกต์และเจ้าของงานตอบได้ คำตอบแรกคือคำตอบที่ใช้", "Questions are on the same page under Questions from agents. Anyone with a role in the project, and the owner of the work, can answer. The first answer is the one used")}</p>
      <List>
        <li>{t("ถ้าคนอื่นรู้ดีกว่า กด ให้คนอื่นตอบ", "If someone else knows better, press Ask someone else to answer")}</li>
        <li>{t("ถ้าเว็บบอกว่าตอบจากเว็บไม่ได้ ให้เจ้าของงานตอบในแชต", "If the page says it cannot be answered here, the owner answers in the chat")}</li>
      </List>
    </Part>
    <Part title={t("ให้คนอื่นอนุมัติแทนตอนลา", "Let someone approve while you are away")}>
      <p>{t("เปิด", "Open")} <Go to="/account">{t("บัญชีของฉัน", "My account")}</Go> {t("แล้วกด มอบให้คนอื่น เลือกคนและช่วงวัน เขากดในชื่อตัวเอง และประวัติบอกว่าแทนคุณ", "and press Delegate, then choose a person and dates. They act under their own name and the history says it was for you")}</p>
    </Part>
  </>;
}

function Machine() {
  const [url, setUrl] = useUrl(), agent: Agent = url.get("agent") === "codex" ? "codex" : "claude", a = AGENTS[agent];
  return <>
    <Choose className="max-w-xs" label={t("ใช้ agent ตัวไหน", "Which agent")} value={agent} options={[["claude", "Claude Code"], ["codex", "Codex"]]} onChange={(x) => setUrl({ agent: x === "claude" ? null : x })} />
    {agent === "codex" && <p className="text-wait">{t("awflow ดูไม่ออกว่าแชต Codex ยังเปิดอยู่ ปิดแชตก่อนรอผลจากเว็บ", "awflow cannot tell whether a Codex chat is open. Close it before you wait for a reply from the web")}</p>}
    <Part title={t("1. เปิด agent", "1. Open the agent")}><AgentOpen agent={agent} />
      <details><summary className="w-fit cursor-pointer text-muted-foreground">{t("เตรียมเครื่องเองในเทอร์มินัล ไม่ให้ agent ทำ", "Prepare the machine in a terminal instead of the agent")}</summary><div className="grid gap-4 pt-4"><AgentSetup agent={agent} /></div></details></Part>
    <Part title={t("2. เชื่อมกับเว็บ", "2. Connect to the web")}>
      <Steps>
        <li>{t("ขอข้อความเชื่อมเครื่องจากผู้ดูแลโปรเจกต์ ตอนที่คุณพร้อมใช้ เพราะรหัสในข้อความใช้ได้ครั้งเดียวภายใน 10 นาที", "Ask a project admin for the connect message when you are ready to use it. Its code works once, for 10 minutes")}</li>
        <li>{t("วางในแชตของ agent แล้วกดอนุญาตเมื่อถูกถาม agent ติดตั้งที่ขาดและเชื่อมให้จนจบ", "Paste it in the agent's chat and allow what it asks. The agent installs what is missing and connects the machine")}</li>
        <li>{t("ทำครั้งเดียวพอ จากนี้ตัวเชื่อมทำงานเองทุกครั้งที่เข้าเครื่อง ไม่ต้องเปิดเทอร์มินัล", "Once is enough. The connector then runs by itself at every login, with no terminal open")}</li>
      </Steps>
    </Part>
    <Part title={t("3. เริ่มงาน", "3. Start work")}>
      <Steps>
        <li>{t(`เปิดเทอร์มินัลอีกหน้าต่างในโฟลเดอร์โปรเจกต์ เปิด ${a.name} แล้วพิมพ์`, `Open another terminal in the project folder, start ${a.name} and type`)}<Cmd text={`${a.start} "${t("สิ่งที่อยากทำ", "what you want built")}"`} /></li>
        <li>{t("ถ้าผู้ดูแลเลือกขั้นไว้บนเว็บ ให้ agent ดึงแผนล่าสุดก่อน", "If the admin chose stages on the web, have the agent get the latest plan first")}<AskAgent text={askSync()} label={t("ข้อความดึงของล่าสุด", "the message to get the latest")} command={`node ${CONNECTOR} plan`} />
          <span className="mt-3 block">{t("แล้วเริ่มงานด้วยคำสั่งนี้แทน", "Then start with this instead")}</span><Cmd text={`${a.start} --scope awflow "${t("สิ่งที่อยากทำ", "what you want built")}"`} /></li>
        <li>{agent === "claude" ? t("เมื่อมีผลจากเว็บรอส่ง เครื่องจะเตือน ให้ปิดหน้าต่างแชตของงานนั้น แล้วจะส่งให้เอง", "When an answer from the web is waiting, this computer tells you. Close that chat window and it is sent") : t("ก่อนให้ใครอนุมัติจากเว็บ ให้ปิดหน้าต่างแชตของงานนั้น เพราะหน้าต่างเดิมไม่เห็นข้อความที่เว็บส่งเข้าไป", "Before anyone approves from the web, close that chat window. An open window does not see what the web sends")}
          {agent === "claude" && <><span className="mt-3 block">{t("อยากกลับไปดูแชตหลัง agent ทำเสร็จ", "To return to the chat after the agent finishes")}</span><Cmd text="claude --resume" /></>}</li>
      </Steps>
    </Part>
    <Part title={t("Repo อ้างอิงให้ agent อ่าน", "Reference repos for the agent")}>
      <Steps>
        <li>{t("ผู้ดูแลโปรเจกต์เปิดโปรเจกต์ แท็บ Repo แล้วกด เพิ่ม repo ใช้กับ repo ที่ agent ควรอ่านแต่ไม่ได้แก้ เช่น API ที่เรียกใช้", "A project admin opens the project's Repo tab and presses Add repo. Use it for repos the agent should read but not change, such as an API you call")}</li>
        <li>{t("ให้ agent ดึง แล้วเปิดแชตใหม่", "Have the agent get them, then open a new chat")}<AskAgent text={askSync()} label={t("ข้อความดึงของล่าสุด", "the message to get the latest")} command={`node ${CONNECTOR} context`} /></li>
        {agent === "codex" && <li>{t("เพิ่มบรรทัดที่คำสั่งบอกลงใน AGENTS.md เพราะ Codex ไม่อ่านไฟล์กฎของ Claude Code เอง", "Add the line it prints to AGENTS.md, because Codex does not read Claude Code's rule files by itself")}</li>}
      </Steps>
      <List>
        <li>{t("ไฟล์อยู่ใน .awflow/context/ ซึ่ง Git ของโปรเจกต์ไม่เก็บ และดึงมาเฉพาะฉบับล่าสุด ไม่มีประวัติ", "The files go in .awflow/context/, which the project's Git ignores. Only the latest version is fetched, without history")}</li>
        <li>{t("ใช้สิทธิ์ Git ของเครื่องนี้ ถ้า git clone repo นั้นเองได้ คำสั่งนี้ก็ดึงได้ เว็บไม่เก็บรหัส", "It uses this machine's Git access. If you can git clone the repo yourself, this works too. The web stores no passwords")}</li>
        <li>{t("agent ถูกบอกให้รันคำสั่งนี้เองก่อนเริ่มงานใหม่ ถ้าใครแก้ไฟล์ในนั้น คำสั่งจะไม่ดึงทับ", "The agent is told to run it before new work. If someone changed files there, it does not overwrite them")}</li>
      </List>
    </Part>
    <Part title={t("Git ใช้ทำอะไร", "What Git is used for")}>
      <List>
        <li>{t("ตัวเชื่อมอ่าน commit จาก Git บนเครื่อง เพื่อแสดงว่า commit ไหนแตะไฟล์ของ Unit ไหน", "The connector reads commits from Git on the machine to show which ones touched each Unit's files")}</li>
        <li>{t("ส่งขึ้นเว็บเฉพาะรหัส ข้อความ ชื่อคนเขียน เวลา และชื่อไฟล์ ไม่ส่งโค้ด", "It sends only the hash, message, author, time and file names. No code")}</li>
        <li>{t("awflow ไม่ commit, push, pull หรือ merge โค้ดของโปรเจกต์ให้ และยังไม่เชื่อมกับ GitLab", "awflow does not commit, push, pull or merge your project's code, and is not connected to GitLab yet")}</li>
        <li>{t("เปิดงานในโปรเจกต์แล้วกดชื่อเอกสารในแท็บเอกสาร อ่านได้ในหน้างานเลย และสลับไปไฟล์อื่นของงานจากรายการด้านซ้ายหรือปุ่มถัดไปท้ายหน้า", "Open a work in a project and choose a document in its Documents tab to read it right there. Move to its other files from the list on the left or with Next at the end of the page")}</li>
        <li>{t("แท็บ Repo ของโปรเจกต์บอกว่า repo เอกสารและ repo โค้ดอยู่ไหน มีกี่ repo ส่วนแท็บงานที่ push ของงานมีหนึ่งบรรทัดต่อ branch พร้อมลิงก์ MR หรือ PR และ commit ที่ยังไม่พบว่า merge อยู่บนสุด ใช้ได้ทั้ง GitHub และ GitLab ที่บริษัทติดตั้งเอง", "The project's Repo tab says where the documents and code live and how many repos there are. The work's Pushed work tab has one line per branch with its merge or pull request and commits, those not seen as merged first, on GitHub and self-hosted GitLab")}</li>
        <li>{t("ลิงก์ทำจากที่อยู่ remote ใน Git โดยตัดชื่อผู้ใช้ รหัสผ่าน และ token ออกบนเครื่องก่อนส่ง เว็บไม่ได้ถาม GitHub หรือ GitLab จึงไม่รู้ว่า MR ถูกปิดหรือมีความเห็นใหม่", "Links are made from the Git remote address. User names, passwords and tokens are removed on the machine before sending. The web does not ask GitHub or GitLab, so it cannot tell that a request was closed or has new comments")}</li>
        <li>{t("ชื่อใน Git ที่ AI-DLC บันทึกไว้ ถ้าตรงกับชื่อหรือชื่อผู้ใช้ในเว็บ คนนั้นนับเป็นเจ้าของงาน", "If the Git name AI-DLC recorded matches a name or username here, that person counts as an owner of the work")}</li>
        <li>{t("ถ้าไม่อยากส่งข้อมูล commit ให้เปิดตัวเชื่อมแบบนี้ ครั้งต่อไปจะจำไว้ให้", "To leave commits out, turn the connector on like this. It is remembered from then on")}<Cmd text={`node ${CONNECTOR} on --no-commits`} /></li>
      </List>
    </Part>
    <Part title={t("เลือกว่าใครส่งข้อความเข้า agent ของคุณได้", "Choose what reaches your agent")}>
      <p>{t("เปิด", "Open")} <Go to="/account">{t("บัญชีของฉัน", "My account")}</Go> {t("แล้วเลือกที่เครื่องของคุณ", "and choose for each machine")}</p>
      <Terms items={[
        [t("ทุกอย่างที่ทีมส่งมา", "Everything the team sends"), t("ค่าเริ่มต้น เข้า agent ได้เลย", "The default. Goes straight to the agent")],
        [t("ให้ฉันดูก่อนถ้ามีข้อความพิมพ์เอง", "Show me first when someone typed text"), t("คำขอแก้ไขและคำตอบที่พิมพ์เองจะรอคุณ ส่วนการอนุมัติ เข้าได้เลย", "Change requests and typed answers wait for you. Approvals go straight in")],
        [t("ให้ฉันดูก่อนทุกครั้ง", "Always show me first"), t("ทุกข้อความจากคนอื่นรอคุณกด ส่งให้ agent", "Every message from others waits until you press Send to agent")],
      ]} />
    </Part>
  </>;
}

function Project() {
  const go = usePlaces();
  return <>
    <Part title={t("ตั้งโปรเจกต์ใหม่", "Set up a new project")}>
      <Steps>
        <li>{t("ผู้ดูแลระบบเพิ่มโปรเจกต์ที่", "A system admin adds the project at")} <Go to={go.system("/projects/new")}>{t("เพิ่มโปรเจกต์", "Add project")}</Go> {t("คนเพิ่มจะได้เป็นผู้ดูแลและได้ทุกบทบาทก่อน", "and starts as its admin with every role")}</li>
        <li>{t("เปิด", "Open")} <Access to={go.settings()} /> {t("แท็บ คน กด เพิ่มคน แล้วเลือกบทบาท คนนั้นต้องมีบัญชีแล้ว", "then People, press Add person and choose roles. They need an account first")}</li>
        <li>{t("แก้บทบาทของตัวเองให้เหลือเท่าที่ทำจริง", "Reduce your own roles to the ones you really do")}</li>
        <li>{t("เพิ่มเครื่อง ตรวจขั้น และตรวจผู้อนุมัติ ตามหัวข้อด้านล่าง", "Add a machine, then check the stages and approvers as described below")}</li>
      </Steps>
    </Part>
    <Part title={t("เพิ่มเครื่อง", "Add a machine")}>
      <Steps>
        <li>{t("เปิด", "Open")} <Go to={go.addMachine}>{t("เพิ่มเครื่อง", "Add machine")}</Go> {t("เลือกว่าเครื่องของใครและใช้ agent ตัวไหน เลือกเจ้าของให้ถูก เพราะเขาจะนับเป็นเจ้าของงาน", "and choose whose machine it is and which agent. Choose carefully: that person counts as the owner of the work")}</li>
        <li>{t("ให้เจ้าของเครื่องเตรียมเครื่องตาม", "Ask the owner to prepare the machine as in")} <Go to="/guide?tab=machine">{t("คู่มือเจ้าของเครื่อง", "the machine owner guide")}</Go></li>
        <li>{t("เมื่อเขาพร้อม กดขอคำสั่ง แล้วส่งให้เขาโดยตรง ใครมีคำสั่งนี้ก็เชื่อมเครื่องได้จนกว่ารหัสจะถูกใช้หรือครบ 10 นาที", "When they are ready, get the command and send it to them directly. Anyone who has it can connect a machine until the code is used or 10 minutes pass")}</li>
        <li>{t("รอหน้าเว็บขึ้น ผ่าน ครบ 4 ข้อ ข้อสุดท้ายผ่านเมื่อเริ่มงานแรกแล้ว", "Wait for all 4 checks to say OK. The last one passes after the first piece of work starts")}</li>
      </Steps>
      <p>{t("ถ้าเว็บเปิดที่ localhost หรือ 127.0.0.1 จะเพิ่มได้เฉพาะเครื่องที่รันเว็บ เครื่องอื่นต้องใช้ที่อยู่เว็บที่เข้าถึงได้", "If awflow is open at localhost or 127.0.0.1, only the machine that runs it can be added. Other machines need an address they can reach")}</p>
    </Part>
    <Part title={t("เปิดปิดขั้น", "Turn stages on or off")}>
      <Steps>
        <li>{t("เปิด", "Open")} <Access to={go.settings("stages")} /> {t("แท็บ ขั้นสูง เลือกขั้นที่ใช้ แล้วกดบันทึก", "then Stages, choose the ones to use and save")}</li>
        <li>{t("ถ้ามีคำเตือนว่าขั้นหนึ่งต้องใช้เอกสารจากขั้นที่ปิดอยู่ ให้เปิดขั้นนั้นหรือยอมรับว่าจะไม่มีเอกสาร", "If a stage is marked as needing documents from one that is off, turn that one on or accept that the documents will be missing")}</li>
        <li>{t("ให้ dev รันในโฟลเดอร์โปรเจกต์ แล้ว commit ไฟล์ตามที่คำสั่งบอก", "Ask a developer to run this in the project folder and commit the files it names")}<Cmd text={`node ${CONNECTOR} plan`} /></li>
        <li>{t("ดูในแท็บเดิมว่าเครื่องขึ้น ใช้แผนล่าสุด", "Check on the same tab that the machine says Up to date")}</li>
      </Steps>
      <List>
        <li>{t("การบันทึกบนเว็บอย่างเดียวยังไม่เปลี่ยนงานบนเครื่อง", "Saving on the web alone does not change work on the machine")}</li>
        <li>{t("มีผลกับงานใหม่ที่เริ่มด้วย --scope awflow เท่านั้น งานที่ทำอยู่ใช้แผนเดิม", "Only new work started with --scope awflow uses it. Work in progress keeps its plan")}</li>
      </List>
    </Part>
    <Part title={t("ตั้งว่าใครอนุมัติขั้นไหน", "Choose who approves each stage")}>
      <p>{t("เปิด", "Open")} <Access to={go.settings("rules")} /> {t("แท็บ กฎการอนุมัติ แล้วกด แก้ ที่ขั้นนั้น วิธีเลือกพร้อมตัวอย่างอยู่ใน", "then Approval rules, and press Edit on the stage. How to choose, with an example, is in")} <Go to="/guide?tab=rules">{t("คู่มือตั้งกฎ", "the rules guide")}</Go></p>
    </Part>
    <Part title={t("ดูแลต่อ", "Day to day")}>
      <List>
        <li><Go to={go.status}>{t("งานของฉัน", "My work")}</Go> {t("บอกผลที่ยังไม่ถึง agent ส่วนเครื่องที่ออฟไลน์ดูในตั้งค่าโปรเจกต์", "shows results that have not reached the agent. Offline machines are in Project settings")}</li>
        <li>{t("แท็บ ขั้นสูง ส่งแจ้งเตือนเข้า Slack, Mattermost หรือระบบของทีม", "The Advanced tab sends events to Slack, Mattermost or your own system")}</li>
        <li>{t("นำคนออกจากโปรเจกต์จะตัดเครื่องของเขา และหยุดผลที่เขากดแต่ยังไม่ถึง agent", "Removing a person disconnects their machines and stops their decisions that have not reached the agent")}</li>
      </List>
    </Part>
  </>;
}

/** ตัวอย่างในหน้านี้คำนวณด้วยกติกาเดียวกับระบบ จึงไม่คลาดจากของจริง */
const DESIGN = "functional-design";
function Rules() {
  const go = usePlaces(), design = stageName(DESIGN), usual = requirementsFor(DESIGN, []), org = [{ stage: DESIGN, requirements: [["QA"]] }];
  return <>
    <Part title={t("กฎคืออะไร", "What a rule is")}>
      <p>{t("กฎบอกว่า ขั้นนี้ใครต้องกดอนุมัติ ก่อน agent จะไปต่อ ทุกขั้นมีกฎเริ่มต้นให้แล้ว ถ้าตรงกับทีม ไม่ต้องตั้งอะไร", "A rule says who must approve a stage before the agent goes on. Every stage already has one. If it suits your team, there is nothing to set")}</p>
    </Part>
    <Part title={t(`ตัวอย่าง ขั้น${design}`, `Example: ${design}`)}>
      <p>{t("กฎเริ่มต้นคือ", "The starting rule is")} <span className="font-medium">{sayRule(usual)}</span></p>
      <Terms items={[
        [t("PO กดคนเดียว", "Only the PO approves"), t("ยังไม่ผ่าน ขาด Tech Lead", "Not enough. The Tech Lead is missing")],
        [t("PO และ BA กด", "The PO and the BA approve"), t("ยังไม่ผ่าน สองคนนี้อยู่กลุ่มเดียวกัน ยังขาด Tech Lead", "Not enough. They are in the same group, and the Tech Lead is still missing")],
        [t("BA และ Tech Lead กด", "The BA and the Tech Lead approve"), t("ผ่าน ผลส่งให้ agent ทำต่อ", "Passes. The result is sent to the agent")],
        [t("ใครคนหนึ่งในนี้กด ขอแก้ไข", "Any one of them requests changes"), t("ส่งให้ agent แก้ทันที ไม่ต้องรอคนอื่น", "Goes to the agent at once, without waiting for the others")],
      ]} />
    </Part>
    <Part title={t("แก้กฎของโปรเจกต์", "Change a project's rule")}>
      <Steps>
        <li>{t("เปิด", "Open")} <Access to={go.settings("rules")} /> {t("แท็บ กฎการอนุมัติ แล้วกด แก้ ที่ขั้นนั้น", "then Approval rules, and press Edit on the stage")}</li>
        <li>{t("ถ้าใครคนหนึ่งผ่านก็พอ ติ๊กทุกบทบาทนั้นในกลุ่มเดียว", "If any one of them is enough, tick those roles in one group")}</li>
        <li>{t("ถ้าต้องผ่านสองฝ่าย กด ต้องให้อีกฝ่ายผ่านด้วย แล้วติ๊กอีกฝ่ายในกลุ่มที่ 2", "If two sides must approve, press Another group must approve too and tick the other side in group 2")}</li>
        <li>{t("อ่านบรรทัด ผ่านเมื่อ ให้ตรงกับที่ต้องการ แล้วกดบันทึก", "Read the Passes when line. If it says what you want, save")}</li>
      </Steps>
      <p>{t("เรื่องที่มีคนกดไปแล้วใช้กฎเดิม เรื่องที่ยังไม่มีใครกดใช้กฎใหม่ทันที", "Items someone has already decided keep the old rule. Items nobody has decided use the new one at once")}</p>
    </Part>
    <Part title={t("กฎมีสามที่ ใช้ต่างกัน", "Rules live in three places")}>
      <Terms items={[
        [t("กฎของโปรเจกต์", "Project rules"), t("ใช้กับโปรเจกต์เดียว คนส่วนใหญ่ตั้งแค่ที่นี่ ผู้ดูแลโปรเจกต์เป็นคนตั้ง", "For one project. Most teams only need this. Set by the project admin")],
        [t("กฎกลาง", "Organisation rules"), <>{t("บังคับทุกโปรเจกต์ ผู้ดูแลระบบตั้งที่", "Enforced in every project. A system admin sets them in")} <Go to={go.system("/org?tab=approvers")}>{t("กฎกลาง", "Organisation rules")}</Go> {t(`เช่น ตั้งขั้น${design}ให้ต้องมี QA ทุกโปรเจกต์ที่ใช้กฎเริ่มต้นจะกลายเป็น`, `and, for example, requiring QA for ${design} turns the starting rule into`)} <span className="font-medium">{sayRule(effectiveRequirements(DESIGN, [], org))}</span></>],
        [t("ชุดกฎ", "Rule sets"), t("แม่แบบ ไม่มีผลเองจนกว่าผู้ดูแลโปรเจกต์กด ใช้ชุดกฎ แล้วกฎจะถูกคัดลอกเข้าโปรเจกต์นั้น แก้ชุดกฎทีหลัง โปรเจกต์เดิมไม่เปลี่ยน", "Templates. They do nothing until a project admin presses Use a rule set, which copies the rules into that project. Later edits to the set do not change it")],
      ]} />
    </Part>
    <Part title={t("สองข้อที่ทำให้เรื่องไม่ผ่าน", "Two options that can stop an approval")}>
      <Terms items={[
        [t("เจ้าของงานอนุมัติงานตัวเองไม่ได้", "Owners cannot approve their own work"), t("ถ้า Tech Lead เป็นเจ้าของเครื่องที่ agent ทำงาน ต้องมี Tech Lead อีกคนมากด", "If the Tech Lead owns the machine the agent runs on, another Tech Lead must approve")],
        [t("หนึ่งคนนับได้บทบาทเดียวต่อเรื่อง", "One person counts for one role per decision"), t(`คนที่เป็นทั้ง PO และ Tech Lead กดขั้น${design}คนเดียวไม่ผ่าน ต้องมีอีกคน`, `Someone who is both PO and Tech Lead cannot pass ${design} alone. A second person is needed`)],
      ]} />
      <p>{t("ทำงานคนเดียวให้ปิดทั้งสองข้อในแท็บ กฎการอนุมัติ ถ้ากดไม่ได้ แปลว่ากฎกลางบังคับไว้", "If you work alone, turn both off under Approval rules. If they are locked, the organisation rules require them")}</p>
    </Part>
  </>;
}

function System() {
  const go = usePlaces(), org = (tab?: string) => go.system(tab ? `/org?tab=${tab}` : "/org");
  return <>
    <Part title={t("เพิ่มคนในทีม", "Add people")}>
      <Steps>
        <li>{t("เปิด", "Open")} <Go to={go.system("/people")}>{t("บัญชีผู้ใช้", "Accounts")}</Go> {t("กด สร้างบัญชี แล้วเลือกชนิดบัญชี ตั้งวันหมดอายุได้", "press Create account and choose the account type. You can set an end date")}</li>
        <li>{t("ส่งรหัสผ่านให้เจ้าตัว และให้เขาเปลี่ยนเองใน บัญชีของฉัน", "Give them the password and ask them to change it in My account")}</li>
        <li>{t("ผู้ดูแลโปรเจกต์เพิ่มเขาเข้าโปรเจกต์และให้บทบาท ยกเว้นผู้ตรวจสอบ ซึ่งเห็นทุกโปรเจกต์อยู่แล้ว", "A project admin adds them to a project with a role. Auditors are the exception: they already see every project")}</li>
      </Steps>
    </Part>
    <Part title={t("เมื่อมีคนออก", "When someone leaves")}>
      <Steps>
        <li>{t("เปิดบัญชีของเขา แท็บ โปรเจกต์และงาน แล้วเลือกคนดูแลงานที่ยังไม่เสร็จ คนรับนับเป็นเจ้าของงานด้วย", "Open their account, then Projects and work, and choose who looks after unfinished work. That person then counts as an owner too")}</li>
        <li>{t("แท็บ เครื่องและการเข้าใช้ กด ปิดบัญชี เขาจะออกจากระบบ เครื่องถูกตัด และผลที่ยังไม่ถึง agent จะหยุด ประวัติยังอยู่", "Under Machines and access, press Disable account. They are signed out, their machines are disconnected and unsent decisions stop. The history stays")}</li>
      </Steps>
    </Part>
    <Part title={t("ตั้งกฎกลาง", "Set organisation rules")}>
      <p><Go to={org()}>{t("กฎกลาง", "Organisation rules")}</Go> {t("ใช้กับทุกโปรเจกต์ โปรเจกต์เพิ่มให้เข้มขึ้นได้ แต่ลดไม่ได้", "apply to every project. A project can be stricter, never looser")}</p>
      <Terms items={[
        [t("ความปลอดภัย", "Security"), t("กันอนุมัติกันเอง ออกจากระบบเอง ถามรหัสผ่านก่อนอนุมัติ ยืนยันตัวตนสองชั้น จำกัด IP และอายุบันทึกตรวจสอบ", "Separation of duties, automatic sign-out, password before approval, two-step sign-in, allowed IP addresses and how long to keep the audit log")],
        [t("ผู้อนุมัติและชุดกฎ", "Approvers and rule sets"), <>{t("ผู้อนุมัติที่ทุกโปรเจกต์ต้องมี และชุดกฎให้โปรเจกต์เลือกใช้ ดู", "Approvers every project must have, and rule sets a project can use. See")} <Go to="/guide?tab=rules">{t("คู่มือตั้งกฎ", "the rules guide")}</Go></>],
        [t("บทบาท", "Roles"), t("เพิ่มหรือเปลี่ยนชื่อบทบาท ลบได้เมื่อไม่มีที่ไหนใช้", "Add or rename roles. A role can be deleted when nothing uses it")],
        [t("แม่แบบเอกสาร", "Templates"), t("หัวข้อที่เอกสารต้องมี ใช้ได้เมื่อ dev ดึงลงโปรเจกต์และคัดลอกตามที่คำสั่งบอก", "Sections a document must have. They take effect once a developer downloads them and copies them as the command says")],
        [t("รหัส API", "API tokens"), t("ให้โปรแกรมอื่นอ่านข้อมูล อนุมัติไม่ได้", "Lets other programs read data. They cannot approve")],
      ]} />
      <p>{t("ยืนยันตัวตนสองชั้นต้องตั้ง AWFLOW_SECRET บนเซิร์ฟเวอร์ก่อน ส่วนอีเมลต้องตั้งค่าส่งเมลก่อน วิธีอยู่ใน README", "Two-step sign-in needs AWFLOW_SECRET on the server, and email needs mail settings. The README explains both")}</p>
    </Part>
    <Part title={t("ตรวจย้อนหลัง", "Look back")}>
      <p><Go to={go.audit}>{t("บันทึกตรวจสอบ", "Audit log")}</Go> {t("เก็บการเข้าใช้ และการแก้บัญชี สิทธิ์ กฎ และเครื่อง ปุ่ม ตรวจว่ามีใครแก้ไหม หารายการที่ถูกแก้หรือลบ", "keeps sign-ins and changes to accounts, access, rules and machines. Check for tampering looks for entries that were changed or deleted")}</p>
    </Part>
    <Part title={t("ถ้าผู้ดูแลเข้าไม่ได้สักคน", "If no admin can sign in")}>
      <p>{t("รันบนเซิร์ฟเวอร์ ในโฟลเดอร์ของ awflow ถ้าใช้ฐานข้อมูลในตัว ต้องหยุดเว็บก่อนและเติม --web-is-stopped คำสั่งนี้ปิดยืนยันตัวตนสองชั้นของบัญชีนั้นด้วย", "Run this on the server, in the awflow folder. With the built-in database, stop the web app first and add --web-is-stopped. It also turns off two-step sign-in for that account")}</p>
      <Cmd text={`npm run recover-admin -- ${t("ชื่อผู้ใช้", "USERNAME")}`} />
    </Part>
  </>;
}

/** รวมทุกคำสั่งไว้ที่เดียว ต้องตรงกับ HELP ใน packages/connector/src/cli.ts และ scripts ใน package.json */
function Commands() {
  const [url, setUrl] = useUrl(), agent: Agent = url.get("agent") === "codex" ? "codex" : "claude", a = AGENTS[agent], go = usePlaces();
  const want = t("สิ่งที่อยากทำ", "what you want built"), user = t("ชื่อผู้ใช้", "USERNAME");
  return <>
    <Part title={t("บอก agent ให้ทำแทน", "Tell the agent to do it")}>
      <p>{t("วางในแชตของ agent ที่เปิดอยู่ในโฟลเดอร์โปรเจกต์ แล้วกดอนุญาตเมื่อถูกถาม หลังเชื่อมเครื่องแล้ว พูดสั้นๆ เช่น ดึงของล่าสุดจากเว็บ ก็ได้", "Paste these in the agent's chat, open in the project folder, and allow what it asks. Once the machine is connected, a short sentence such as get the latest from awflow works too")}</p>
      <Terms items={[
        [t("เชื่อมเครื่องครั้งแรก", "Connect a machine the first time"), <>{t("ขอข้อความที่", "Get the message from")} <Access to={go.addMachine} /> {t("แล้วกด เพิ่มเครื่อง ทำครั้งเดียวต่อโปรเจกต์", "with Add machine. Once per project")}</>],
        [t("ดึงขั้นตอนงาน repo อ้างอิง และแม่แบบล่าสุด", "Get the latest stages, reference repos and templates"), <Cmd key="sync" chat text={askSync()} />],
        [t("อัปเดตตัวเชื่อม", "Update the connector"), <Cmd key="update" chat text={askUpdate(window.location.origin)} />],
        [t("เช็กว่าทำงานอยู่ไหม", "Check that it works"), <Cmd key="check" chat text={askCheck()} />],
        [t("หยุดตัวเชื่อม", "Stop the connector"), <>{t("ผลอนุมัติจากเว็บจะรอจนกว่าจะเปิดใหม่", "Approvals from the web wait until it is on again")}<Cmd chat text={askStop()} /></>],
      ]} />
    </Part>
    <Part title={t("ตัวเชื่อม สำหรับคนที่อยากพิมพ์เอง", "Connector, for those who prefer to type")}>
      <p>{t("รันในโฟลเดอร์โปรเจกต์", "Run these in the project folder")}</p>
      <Terms items={[
        [t("เชื่อมเครื่องครั้งแรก", "Connect a machine the first time"), <>{t("คำสั่งมีรหัสใช้ครั้งเดียว ขอได้ที่", "The command has a one-time code. Get it from")} <Access to={go.addMachine} /> {t("แล้วกด เพิ่มเครื่อง", "with Add machine")}</>],
        [t("ให้ทำงานเบื้องหลัง", "Run it in the background"), <>{t("เปิดเองทุกครั้งที่เข้าเครื่อง หยุดด้วย off และดูสถานะด้วย status", "Starts by itself at every login. Stop it with off and see how it is doing with status")}<Cmd text={`node ${CONNECTOR} on`} /></>],
        [t("ดึงทุกอย่างจากเว็บในครั้งเดียว", "Get everything from the web in one go"), <Cmd key="all" text={`node ${CONNECTOR} sync`} />],
        [t("เปิดในเทอร์มินัลแทนเบื้องหลัง", "Run it in a terminal instead of the background"), <>{t("เปิดเทอร์มินัลทิ้งไว้ระหว่างทำงาน กด Ctrl+C เพื่อหยุด", "Keep the terminal open while you work. Press Ctrl+C to stop")}<Cmd text={`node ${CONNECTOR} start`} /></>],
        [t("นำขั้นที่เลือกบนเว็บลงโปรเจกต์", "Put the stages chosen on the web into the project"), <Cmd key="plan" text={`node ${CONNECTOR} plan`} />],
        [t("ดึง repo อ้างอิงมาให้ agent อ่าน", "Get the reference repos for the agent"), <Cmd key="context" text={`node ${CONNECTOR} context`} />],
        [t("ดึงแม่แบบเอกสารของทีม", "Get the team's document templates"), <>{t("ไฟล์อยู่ใน awflow-templates/ เติม --replace เพื่อทับไฟล์ที่ต่างกัน หรือ --out ตามด้วยชื่อโฟลเดอร์เพื่อเก็บที่อื่น", "Files go in awflow-templates/. Add --replace to overwrite files that differ, or --out and a folder name to put them elsewhere")}<Cmd text={`node ${CONNECTOR} templates`} /></>],
        [t("อัปเดตตัวเชื่อม", "Update the connector"), <>{t("ไม่ต้องจับคู่ใหม่ ถ้าเปิดตัวเดิมไว้ในเทอร์มินัล ให้หยุดก่อน", "No new pairing needed. If the old one is open in a terminal, stop it first")}<Cmd text={updateCommand(window.location.origin)} /></>],
        [t("ดูคำสั่งทั้งหมดในเทอร์มินัล", "List the commands in the terminal"), <Cmd key="help" text={`node ${CONNECTOR}`} />],
      ]} />
    </Part>
    <Part title={t("ตัวเลือกที่เติมท้าย on หรือ start", "Options to add after on or start")}>
      <Terms items={[
        ["--no-commits", t("ไม่ส่งข้อมูล commit ของ Git ขึ้นเว็บ", "Do not send Git commit information")],
        ["--interval 10", t("ตรวจทุก 10 วินาที ปกติทุก 3 วินาที", "Check every 10 seconds. The usual is 3")],
        ['--claude-args="--permission-mode acceptEdits --model sonnet"', t("ตัวเลือกที่ส่งให้ Claude Code ค่าที่ใส่แทนค่าเดิมทั้งหมด จึงต้องใส่ --permission-mode acceptEdits ไว้ด้วยถ้ายังอยากใช้", "Options passed to Claude Code. They replace the default, so keep --permission-mode acceptEdits if you still want it")],
        ['--codex-args="--sandbox workspace-write"', t("ตัวเลือกที่ส่งให้ Codex แทนค่าเดิมทั้งหมดเหมือนกัน", "Options passed to Codex. They replace the default too")],
        ["--dir /path/to/project", t("ใช้เมื่อไม่ได้อยู่ในโฟลเดอร์โปรเจกต์ เติมได้ทุกคำสั่งของตัวเชื่อม", "For when you are not in the project folder. Works with every connector command")],
      ]} />
    </Part>
    <Part title={t("เริ่มงานและคุยกับ agent", "Start work and talk to the agent")}>
      <Choose className="max-w-xs" label={t("ใช้ agent ตัวไหน", "Which agent")} value={agent} options={[["claude", "Claude Code"], ["codex", "Codex"]]} onChange={(x) => setUrl({ agent: x === "claude" ? null : x })} />
      <Terms items={[
        [t("เริ่มงานใหม่ พิมพ์ในแชต", "Start new work, typed in the chat"), <Cmd key="new" text={`${a.start} "${want}"`} />],
        [t("เริ่มงานด้วยขั้นที่เลือกบนเว็บ พิมพ์ในแชต", "Start with the stages chosen on the web, typed in the chat"), <>{t("ให้ agent ดึงของล่าสุดก่อน", "Have the agent get the latest first")}<Cmd text={`${a.start} --scope awflow "${want}"`} /></>],
        ...(agent === "claude" ? [[t("กลับไปแชตเดิม รันในเทอร์มินัล", "Return to an earlier chat, run in the terminal"), <Cmd key="resume" text="claude --resume" />] as const] : []),
        [t("ใส่ AI-DLC ลงโปรเจกต์และตรวจว่าพร้อม รันในเทอร์มินัล", "Set up AI-DLC in the project and check it, run in the terminal"), <Cmd key="config" text={`aidlc config --harness ${agent} && aidlc doctor`} />],
      ]} />
    </Part>
    <Part title={t("เซิร์ฟเวอร์ รันในโฟลเดอร์ awflow", "Server, run in the awflow folder")}>
      <Terms items={[
        [t("เปิดเว็บบนเครื่องตัวเอง", "Run the web app on your own machine"), <><Cmd text="npm install" /><Cmd text="npm run dev" /></>],
        [t("เปิดด้วย Docker หรืออัปเดตหลังดึงโค้ดใหม่", "Run with Docker, or update after getting new code"), <Cmd key="docker" text="docker compose up -d --build" />],
        [t("สำรองข้อมูล เมื่อใช้ Docker", "Back up, with Docker"), <Cmd key="dump" text="docker compose exec -T db pg_dump -U awflow -Fc awflow > awflow.dump" />],
        [t("สำรองข้อมูล เมื่อใช้ฐานข้อมูลในตัว", "Back up, with the built-in database"), <>{t("หยุดเว็บก่อน วิธีกู้คืนอยู่ใน README", "Stop the web app first. The README explains how to restore")}<Cmd text="tar -czf awflow-data.tgz -C .data db" /></>],
        [t("กู้บัญชีผู้ดูแล เมื่อใช้ Docker", "Recover an admin account, with Docker"), <>{t("ออกรหัสผ่านชั่วคราวและปิดยืนยันตัวตนสองชั้นของบัญชีนั้น", "Gives a temporary password and turns off two-step sign-in for that account")}<Cmd text={`docker compose exec web node recover-admin.mjs ${user}`} /></>],
        [t("กู้บัญชีผู้ดูแล เมื่อใช้ฐานข้อมูลในตัว", "Recover an admin account, with the built-in database"), <>{t("หยุดเว็บก่อน ถ้าเข้าไม่ได้เพราะจำกัดเครือข่าย เติม --clear-networks", "Stop the web app first. If network limits lock you out, add --clear-networks")}<Cmd text={`npm run recover-admin -- ${user} --web-is-stopped`} /></>],
      ]} />
    </Part>
  </>;
}

function Fix() {
  const go = usePlaces();
  return <Part title={t("อาการและวิธีแก้", "Problems and what to do")}>
    <Terms items={[
      [t("ไม่เห็นโปรเจกต์เลย", "You see no projects"), t("ขอให้ผู้ดูแลโปรเจกต์เพิ่มชื่อคุณ", "Ask a project admin to add you")],
      [t("ไม่มีปุ่มอนุมัติ", "There is no Approve button"), t("บทบาทของคุณไม่ได้ดูแลขั้นนั้น เป็นงานของคุณเอง หรือคุณกดไปแล้ว ข้อความในกล่องอนุมัติบอกว่าเป็นข้อไหน", "Your role does not cover the stage, it is your own work, or you already decided. The approval box says which")],
      [t("กดแล้ว agent ไม่ทำต่อ", "You decided but the agent does not continue"), <>{t("ดูข้อความในกล่องอนุมัติ ถ้ารอเครื่อง ให้ดูหัวข้อ เครื่องขึ้นออฟไลน์ ด้านล่าง ถ้าส่งไม่สำเร็จ กด ส่งอีกครั้ง ผู้ดูแลดูรวมได้ที่", "Read the approval box. If it waits for the machine, see The machine is offline below. If sending failed, press Send again. Admins see them all in")} <Go to={go.status}>{t("งานของฉัน", "My work")}</Go></>],
      [t("AI-DLC ยังไม่บันทึกผล", "AI-DLC has not recorded the result"), t("เปิดแชตดูว่า agent ถามอะไรต่อไหม ตรวจก่อนกดส่งอีกครั้ง จะได้ไม่ส่งซ้ำ", "Open the chat and see if the agent asked something else. Check before sending again so it is not sent twice")],
      [t("งานหยุดกลางทางหลังส่งเข้าแชต", "Work stops halfway after it is sent to the chat"), t("เปิด agent ในโฟลเดอร์นั้นด้วยตัวเองหนึ่งครั้งแล้วยอมรับ trust แท็บ บันทึก ของงานบอกคำสั่งที่เครื่องไม่อนุญาต", "Open the agent in that folder yourself once and accept the trust prompt. The work's Log tab lists commands the machine did not allow")],
      [t("เครื่องขึ้นออฟไลน์", "The machine is offline"), <>{t("เครื่องไม่ได้ติดต่อเว็บเกิน 1 นาที ดูก่อนว่าเครื่องเปิดอยู่ ไม่ได้หลับ และต่อเน็ตได้ ถ้ายังไม่หาย ให้เจ้าของเครื่องบอก agent", "It has not contacted the web for over a minute. See that the machine is on, awake and online. If that is not it, the machine owner tells the agent")}<AskAgent text={askCheck()} label={t("ข้อความเช็กตัวเชื่อม", "the check message")} command={`node ${CONNECTOR} on`} /></>],
      [t("ไม่พบโฟลเดอร์ aidlc/", "No aidlc/ folder"), t("คุณอยู่ผิดโฟลเดอร์ หรือยังไม่ได้ใส่ AI-DLC ลงโปรเจกต์ ดูคู่มือเจ้าของเครื่อง ข้อ 1", "You are in the wrong folder, or AI-DLC is not set up in the project. See step 1 of the machine owner guide")],
      [t("รหัสจับคู่ไม่ถูกต้องหรือหมดอายุแล้ว", "The pairing code is wrong or has expired"), t("ขอข้อความใหม่จากผู้ดูแลโปรเจกต์", "Ask a project admin for a new message")],
      [t("เครื่องนี้ถูกยกเลิกสิทธิ์", "This machine was disconnected"), t("ผู้ดูแลต้องเพิ่มเครื่องใหม่ แล้วคุณวางข้อความที่ได้ในแชตของ agent", "An admin adds the machine again and you paste the new message in the agent's chat")],
      [t("ตัวเชื่อมรุ่นเก่า", "Old connector"), <>{t("ยังใช้ได้แต่ไม่ได้ของใหม่ ถ้าเปิดตัวเดิมไว้ในเทอร์มินัล กด Ctrl+C ที่หน้าต่างนั้นก่อน ไม่ต้องจับคู่ใหม่", "It still works but lacks new features. If the old one is open in a terminal, press Ctrl+C there first. No new pairing needed")}<AskAgent text={askUpdate(window.location.origin)} label={t("ข้อความอัปเดต", "the update message")} command={updateCommand(window.location.origin)} /></>],
      [t("ไม่เห็น MR หรือ PR ของงาน", "The work shows no merge or pull request"), t("เครื่องรู้เลข MR หรือ PR เมื่อ agent เปิดจากแชต เมื่อ GitLab ตอบลิงก์กลับมาตอน push หรือหลัง merge แล้ว fetch ลงเครื่อง ถ้าเปิดบนหน้าเว็บของ GitLab เอง ให้กดค้นหา MR ในแท็บงานที่ push ส่วน MR ที่ถูกปิดหรือมีความเห็นใหม่ เครื่องไม่รู้ ต้องเปิดลิงก์ดู", "The machine learns the number when the agent opens it from the chat, when GitLab returns its link on a push, or after it is merged and fetched. If someone opened it on the GitLab site, use Find MR in Pushed work. Closed requests and new comments are not known here, so open the link to check")],
      [t("ไม่เห็น commit ของงาน", "The work shows no commits"), t("โฟลเดอร์ไม่ได้ใช้ Git ยังไม่มี commit ที่แตะไฟล์ของ Unit หรือเปิดตัวเชื่อมด้วย --no-commits", "The folder does not use Git, no commit has touched the Unit's files yet, or the connector was started with --no-commits")],
      [t("ปิดขั้นบนเว็บแล้ว แต่งานยังทำขั้นนั้น", "A stage is off on the web but work still does it"), t("งานนั้นเริ่มก่อนเปลี่ยน ยังไม่ได้ดึงแผนล่าสุดลงเครื่อง หรือไม่ได้เริ่มด้วย --scope awflow", "The work started before the change, the latest plan was not put on the machine, or it was not started with --scope awflow")],
    ]} />
  </Part>;
}
