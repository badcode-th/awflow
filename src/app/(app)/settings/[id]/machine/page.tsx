"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Choose, Empty, LinkButton, Load, PageHead, Pill, TextButton } from "@/components/bits";
import { AGENTS, AgentOpen, AgentSetup, type Agent } from "@/components/agent-setup";
import { AskAgent, Cmd } from "@/components/connector-help";
import { askCheck, askConnect, askStop, connectCommand, CONNECTOR } from "@/lib/agent-ask";
import { useMe } from "@/components/first-run";
import { useUrl } from "@/components/paged";
import { Pick } from "@/components/pick";
import { api, post } from "@/lib/api";
import { people } from "@/lib/pick";
import type { MachineItem, PairCode, ProjectAdmin } from "@/lib/types";
import { t } from "@/lib/i18n";

const CODE_MS = 10 * 60_000;
type Message = PairCode & { owner: string; agent: Agent; text: string; command: string; expires: number };

/** Safari ยอมให้คัดลอกเฉพาะตอนที่กด จึงส่งข้อความที่ยังรออยู่เข้า clipboard ไปก่อน */
async function copyLater(text: Promise<string>) {
  if (typeof ClipboardItem === "undefined") return navigator.clipboard.writeText(await text);
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((x) => new Blob([x], { type: "text/plain" })) })]);
}

/** เพิ่มเครื่องในหน้าเดียว: คัดลอกข้อความ แล้ววางใน agent สถานะขึ้นเองใต้ปุ่ม */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin", id], queryFn: () => api<ProjectAdmin>(`/projects/${id}`), refetchInterval: 3_000 });
  const me = useMe(), [url, setUrl] = useUrl();
  const [message, setMessage] = useState<Message | null>(null), [copied, setCopied] = useState<boolean | null>(null), [change, setChange] = useState(false), [busy, setBusy] = useState(false), [now, setNow] = useState(0);
  useEffect(() => { const x = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(x); }, []);
  const agent: Agent = url.get("agent") === "codex" ? "codex" : "claude", machineId = url.get("machine"), a = AGENTS[agent];
  const back = { href: `/settings/${id}?tab=machines`, label: t("ตั้งค่าโปรเจกต์", "Project settings") };
  return <Load q={q}>{(p) => {
    if (p.demo) return <Empty title={t("โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง", "The sample project does not use real machines")} />;
    const members = p.members.filter((m) => !m.disabled), find = (x?: string | null) => members.find((m) => m.id === x)?.id;
    const owner = find(url.get("owner")) ?? find(me.data?.id) ?? members[0]?.id ?? "";
    const machine = p.machines.find((m) => m.id === machineId) ?? null;
    const usable = message && message.owner === owner && message.agent === agent && message.expires > now && !machine ? message : null;
    const copy = async () => {
      setBusy(true);
      const made = usable ? Promise.resolve(usable) : post<PairCode>(`/projects/${id}/pair`, { userId: owner }).then((x): Message => {
        const site = window.location.origin;
        return { ...x, owner, agent, text: askConnect(site, x.code, a, agent), command: connectCommand(site, x.code), expires: Date.now() + CODE_MS };
      });
      // เบราว์เซอร์ให้คัดลอกได้เฉพาะ https หรือ localhost ที่อื่นยังลากเลือกเองได้
      const wrote = window.isSecureContext ? copyLater(made.then((x) => x.text)).then(() => true, () => false) : Promise.resolve(false);
      try { const m = await made; setMessage(m); setCopied(await wrote); setUrl({ machine: m.machineId }); }
      catch (e) { toast.error((e as Error).message); }
      finally { setBusy(false); }
    };
    const expired = message && !machine && message.expires <= now;
    return <>
      <PageHead back={back} title={t("เพิ่มเครื่อง", "Add a machine")} sub={<p className="text-muted-foreground">{p.name}</p>} />
      <div className="grid max-w-2xl min-w-0 gap-6">
        <div>
          <p>{t("เครื่องของ", "Machine of")}{" "}<b>{owner === me.data?.id ? t("คุณ", "you") : members.find((m) => m.id === owner)?.name}</b>{" "}{t("ใช้", "using")}{" "}<b>{a.name}</b>{" "}<TextButton onClick={() => setChange(!change)}>{change ? t("ซ่อน", "Hide") : t("เปลี่ยน", "Change")}</TextButton></p>
          {change && <div className="grid max-w-sm gap-4">
            <Pick label={t("เครื่องนี้ของใคร", "Whose machine is this")} value={owner} options={people(members)} onChange={(x) => { setUrl({ owner: x, machine: null }); }} />
            <Choose label={t("ใช้ agent ตัวไหน", "Which agent")} value={agent} options={[["claude", "Claude Code"], ["codex", "Codex"]]} onChange={(x) => setUrl({ agent: x, machine: null })} />
          </div>}
          {agent === "codex" && <p className="text-wait">{t("awflow ดูไม่ออกว่าแชต Codex ยังเปิดอยู่ ปิดแชตก่อนรอผลจากเว็บ", "awflow cannot tell whether a Codex chat is open. Close it before you wait for a reply from the web")}</p>}
        </div>
        <div>
          <p>{agent === "claude" ? t("เปิด Claude Code ในโฟลเดอร์โปรเจกต์ กดยอมรับ trust แล้ววางข้อความนี้", "Open Claude Code in the project folder, accept the trust prompt, then paste this message") : t("เปิด Codex ในโฟลเดอร์โปรเจกต์ เลือก Trust all and continue แล้ววางข้อความนี้", "Open Codex in the project folder, choose Trust all and continue, then paste this message")}</p>
          <BigButton className="mt-3" disabled={busy || !owner} onClick={copy}>{copied && usable ? t("คัดลอกแล้ว กดเพื่อคัดลอกอีกครั้ง", "Copied. Press to copy again") : t("คัดลอกข้อความ", "Copy the message")}</BigButton>
          <p className="mt-1 text-[15px] text-muted-foreground">{t("รหัสสร้างตอนกดคัดลอก ใช้ได้ครั้งเดียวใน 10 นาที agent จะขออนุญาตก่อนรันแต่ละคำสั่ง", "The code is made when you copy. It works once, for 10 minutes. The agent asks before it runs each command")}</p>
          {expired && <p className="text-wait">{t("รหัสหมดอายุแล้ว กดคัดลอกอีกครั้ง", "The code has expired. Copy again")}</p>}
          {usable && copied === false && <><p className="mt-2 text-wait">{t("คัดลอกอัตโนมัติไม่ได้ ให้เลือกข้อความด้านล่างเอง", "Could not copy by itself. Select the text below")}</p><Cmd chat text={usable.text} label={t("ข้อความเชื่อมเครื่อง", "the connect message")} /></>}
          {usable && <details className="mt-2"><summary className="w-fit cursor-pointer text-[15px] text-muted-foreground">{t("ดูข้อความ หรือทำเองในเทอร์มินัล", "See the message, or do it in a terminal")}</summary>
            {copied !== false && <Cmd chat text={usable.text} label={t("ข้อความเชื่อมเครื่อง", "the connect message")} />}<Cmd text={usable.command} /></details>}
          {["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) && <p className="mt-2 text-wait">{t("ที่อยู่เว็บตอนนี้ใช้ได้เฉพาะเครื่องที่รันเว็บ ถ้าจะเพิ่มเครื่องอื่น ให้เปิดเว็บด้วยที่อยู่ที่เครื่องนั้นเข้าถึงได้ก่อน", "This web address only works on the machine that runs awflow. To add another machine, open awflow at an address that machine can reach")}</p>}
        </div>
        {machine ? <>
          <Verify m={machine} agent={agent} planned={p.plan.on !== null} stages={`/settings/${id}?tab=stages`} />
          <div className="flex flex-wrap gap-3"><LinkButton href={back.href}>{t("เสร็จ", "Finish")}</LinkButton><BigButton variant="outline" onClick={() => { setMessage(null); setCopied(null); setUrl({ machine: null }); }}>{t("เพิ่มอีกเครื่อง", "Add another machine")}</BigButton></div>
        </> : machineId && <p role="status" className="border-t pt-3 text-muted-foreground">{t("กำลังรอเครื่อง สถานะจะขึ้นเองเมื่อเชื่อมสำเร็จ", "Waiting for the machine. The status appears by itself once it connects")}</p>}
        <details><summary className="w-fit cursor-pointer text-muted-foreground">{t("ข้อมูลอะไรจากเครื่องนี้จะขึ้นเว็บ", "What this machine sends to awflow")}</summary><div className="grid gap-2 pt-3">
          <ul className="list-disc pl-5">
            <li>{t("สถานะงาน และเอกสาร Markdown กับรูปใต้โฟลเดอร์ aidlc/", "Work status, and the Markdown documents and images under aidlc/")}</li>
            <li>{t("คำถามของ agent และข้อความล่าสุดในแชตตอนที่ถาม", "The agent's questions and its last chat message when it asked")}</li>
            <li>{t("commit ที่เกี่ยวข้อง: รหัส ข้อความ ผู้เขียน และชื่อไฟล์", "Related commits: id, message, author and file names")}</li>
            <li>{t("ชื่อ repo, branch และที่อยู่เว็บของ repo", "Repo names, branches and web addresses")}</li>
          </ul>
          <p>{t("ไม่ส่ง source code ค่าที่ดูเหมือนรหัสลับจะถูกตัดออก แต่อาจตัดได้ไม่ครบ อย่าเก็บรหัสผ่านหรือข้อมูลลูกค้าไว้ใน aidlc/", "Source code is not sent. Values that look like secrets are removed, but not all may be caught. Keep passwords and customer data out of aidlc/")}</p>
          <p className="text-muted-foreground">{t("ไม่อยากส่งข้อมูล commit ให้รันคำสั่งนี้หลังเชื่อมเครื่อง", "To leave commits out, run this after the machine is connected")}</p>
          <Cmd text={`node ${CONNECTOR} on --no-commits`} />
        </div></details>
        <details><summary className="w-fit cursor-pointer text-muted-foreground">{t("ยังไม่ได้ติดตั้ง agent หรืออยากเตรียมเครื่องเอง", "No agent yet, or prepare the machine yourself")}</summary><div className="grid gap-4 pt-4"><AgentOpen agent={agent} /><AgentSetup agent={agent} /></div></details>
      </div>
    </>;
  }}</Load>;
}

function Verify({ m, agent, planned, stages }: { m: MachineItem; agent: Agent; planned: boolean; stages: string }) {
  const a = AGENTS[agent];
  return <>
    <ul className="grid gap-3" aria-live="polite">
      <Result ok text={t(`จับคู่กับ ${m.name} แล้ว`, `Paired with ${m.name}`)} />
      <Result ok={m.online} text={m.online ? t("ตัวเชื่อมติดต่อเว็บอยู่", "The connector is in contact") : t("ตัวเชื่อมยังไม่ติดต่อมา", "The connector is not in contact")}>{!m.online && <><AskAgent text={askCheck()} label={t("ข้อความเช็กตัวเชื่อม", "the check message")} command={`node ${CONNECTOR} on`} /></>}</Result>
      <Result ok={!!m.aidlcVersion} text={m.aidlcVersion ? t(`พบ AI-DLC ${m.aidlcVersion} ในโปรเจกต์`, `Found AI-DLC ${m.aidlcVersion} in the project`) : t("ยังไม่พบ AI-DLC ในโปรเจกต์", "AI-DLC not found in the project yet")}>{!m.aidlcVersion && <>{t("รันในโฟลเดอร์โปรเจกต์", "Run this in the project folder")}<Cmd text={`aidlc config --harness ${agent} && aidlc doctor`} /></>}</Result>
      <Result ok={!!m.workId} text={m.workId ? t("พบแชตของ agent บนเครื่องนี้", "Found the agent's chat on this machine") : t("ยังไม่พบแชตของ agent เริ่มงานแรกเพื่อตรวจข้อนี้", "No agent chat yet. Start the first piece of work to check this")}>
        {m.workId ? <Link href={`/works/${m.workId}`} className="underline underline-offset-3">{t("เปิดดูงาน", "Open the work")}</Link> : <>
          {planned && <p>{t("โปรเจกต์นี้เลือกขั้นไว้บนเว็บ ให้", "This project has its stages chosen on the web.")} <Link href={stages} className="underline underline-offset-3">{t("นำแผนลงโปรเจกต์ก่อน", "Put the plan into the project first")}</Link></p>}
          <p>{t(`เปิดเทอร์มินัลอีกหน้าต่างในโฟลเดอร์โปรเจกต์ เปิด ${a.name} แล้วพิมพ์`, `Open another terminal in the project folder, start ${a.name} and type`)}</p><Cmd text={`${a.start} ${planned ? "--scope awflow " : ""}"${t("สิ่งที่อยากทำ", "what you want built")}"`} /></>}
      </Result>
    </ul>
    <div><p>{t("ตั้งครั้งเดียวพอ จากนี้ตัวเชื่อมทำงานเองทุกครั้งที่เข้าเครื่อง ไม่ต้องเปิดเทอร์มินัล ระหว่างเครื่องหลับหรือปิด ผลอนุมัติจะรอ ถ้าอยากหยุด บอก agent", "This is a one-time setup. The connector now runs by itself at every login, with no terminal open. While the machine sleeps or is off, approvals wait. To stop it, tell the agent")}</p><Cmd chat text={askStop()} label={t("ข้อความหยุดตัวเชื่อม", "the stop message")} /></div>
  </>;
}
function Result({ ok, text, children }: { ok: boolean; text: string; children?: React.ReactNode }) {
  return <li className="border-b pb-3"><div className="flex gap-4"><span className="min-w-0 flex-1 font-medium">{text}</span><Pill text={ok ? t("ผ่าน", "OK") : t("รอ", "Waiting")} tone={ok ? "ok" : "wait"} /></div>{children && <div className="mt-1 text-muted-foreground [&_code]:text-foreground">{children}</div>}</li>;
}
