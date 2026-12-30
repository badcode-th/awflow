"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { cn } from "cn";
import { BigButton, Choose, Empty, LinkButton, Load, PageHead, Pill } from "@/components/bits";
import { Cmd, CONNECTOR } from "@/components/connector-help";
import { useMe } from "@/components/first-run";
import { useUrl } from "@/components/paged";
import { Pick } from "@/components/pick";
import { api, post } from "@/lib/api";
import { people } from "@/lib/pick";
import type { MachineItem, PairCode, ProjectAdmin } from "@/lib/types";
import { t } from "@/lib/i18n";

type Agent = "claude" | "codex";
const AGENTS = {
  claude: { name: "Claude Code", command: "claude", start: "/aidlc", install: "https://code.claude.com/docs/en/setup" },
  codex: { name: "Codex", command: "codex", start: "$aidlc", install: "https://developers.openai.com/codex/cli" },
} as const;
const STEPS = [t("เลือกเครื่องและ agent", "Machine and agent"), t("ตั้งค่า agent", "Set up the agent"), t("เชื่อมเครื่อง", "Connect"), t("ตรวจว่าใช้ได้", "Check it works")];
const CODE_MS = 10 * 60_000;

/** เพิ่มเครื่องทีละขั้น ตั้งค่า AI-DLC ก่อนจับคู่ เพราะตัวเชื่อมต้องเจอโฟลเดอร์ aidlc/ */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["admin", id], queryFn: () => api<ProjectAdmin>(`/projects/${id}`) });
  const me = useMe(), [url, setUrl] = useUrl();
  const [pair, setPair] = useState<PairCode | null>(null);
  const agent: Agent = url.get("agent") === "codex" ? "codex" : "claude", machineId = url.get("machine");
  const back = { href: `/settings/${id}?tab=machines`, label: t("สิทธิ์และเครื่อง", "Access and machines") };
  const getCode = useMutation({ mutationFn: (userId: string) => post<PairCode>(`/projects/${id}/pair`, { userId }), onError: (e) => { toast.error(e.message); }, onSuccess: (x) => { setPair(x); setUrl({ step: 3, machine: x.machineId }); } });
  return <Load q={q}>{(p) => {
    if (p.demo) return <Empty title={t("โปรเจกต์ตัวอย่างไม่ใช้เครื่องจริง", "The sample project does not use real machines")} />;
    const members = p.members.filter((m) => !m.disabled), find = (x?: string | null) => members.find((m) => m.id === x)?.id;
    const owner = find(url.get("owner")) ?? find(me.data?.id) ?? members[0]?.id ?? "";
    const machine = p.machines.find((m) => m.id === machineId) ?? null, asked = Number(url.get("step"));
    // เครื่องจับคู่เสร็จจากเทอร์มินัล หน้านี้จึงไปขั้นตรวจให้เอง
    const step = asked >= 3 ? (machine ? 4 : 3) : asked === 2 ? 2 : 1;
    return <>
      <PageHead back={back} title={t("เพิ่มเครื่อง", "Add a machine")} sub={<p className="text-muted-foreground">{p.name}</p>} />
      <ol aria-label={t("ขั้นตอน", "Steps")} className="flex flex-wrap gap-x-6 gap-y-1 border-b pb-3">
        {STEPS.map((name, i) => <li key={name} aria-current={i + 1 === step ? "step" : undefined} className={cn("text-muted-foreground", i + 1 === step && "font-medium text-foreground")}>{i + 1}. {name}</li>)}
      </ol>
      <div className="grid max-w-2xl min-w-0 gap-6">
        {step === 1 && <>
          <Pick label={t("เครื่องนี้ของใคร", "Whose machine is this")} value={owner} options={people(members)} onChange={(x) => setUrl({ owner: x })} />
          <Choose label={t("ใช้ agent ตัวไหน", "Which agent")} value={agent} options={[["claude", "Claude Code"], ["codex", "Codex"]]} onChange={(x) => setUrl({ agent: x })} />
          {agent === "codex" && <p className="text-wait">{t("Codex ส่งข้อความเข้าแชตได้ แต่ยังไม่เคยลองอนุมัติจากเว็บกับ Codex จริง", "awflow can send to Codex chats, but approving from the web has not been tried with a real Codex agent yet")}</p>}
          <div><BigButton disabled={!owner} onClick={() => setUrl({ step: 2, owner, agent })}>{t("ต่อไป", "Next")}</BigButton></div>
        </>}
        {step === 2 && <>
          <Setup agent={agent} />
          <div className="flex flex-wrap gap-3"><BigButton disabled={getCode.isPending || !owner} onClick={() => getCode.mutate(owner)}>{t("ทำครบแล้ว ขอคำสั่งเชื่อมเครื่อง", "Done, get the connect command")}</BigButton><BigButton variant="outline" onClick={() => setUrl({ step: null })}>{t("ย้อนกลับ", "Back")}</BigButton></div>
        </>}
        {step === 3 && <>
          {pair && pair.machineId === machineId ? <Connect key={pair.code} code={pair.code} busy={getCode.isPending} onNew={() => getCode.mutate(owner)} />
            : <div><p>{t("รหัสเดิมแสดงซ้ำไม่ได้ ขอใหม่ได้เลย", "The earlier code cannot be shown again. Get a new one")}</p><BigButton className="mt-3" disabled={getCode.isPending || !owner} onClick={() => getCode.mutate(owner)}>{t("ขอคำสั่งใหม่", "Get a new command")}</BigButton></div>}
          <div><BigButton variant="outline" onClick={() => setUrl({ step: 2, machine: null })}>{t("ย้อนกลับ", "Back")}</BigButton></div>
        </>}
        {step === 4 && machine && <>
          <Verify m={machine} agent={agent} planned={p.plan.on !== null} stages={`/settings/${id}?tab=stages`} />
          <div className="flex flex-wrap gap-3"><LinkButton href={back.href}>{t("เสร็จ", "Finish")}</LinkButton><BigButton variant="outline" onClick={() => { setPair(null); setUrl({ step: null, machine: null }); }}>{t("เพิ่มอีกเครื่อง", "Add another machine")}</BigButton></div>
        </>}
      </div>
    </>;
  }}</Load>;
}

const Steps = ({ children }: { children: React.ReactNode }) => <ol className="grid min-w-0 list-decimal gap-5 pl-5">{children}</ol>;

function Setup({ agent }: { agent: Agent }) {
  const a = AGENTS[agent];
  return <>
    <p>{t("ทำในเทอร์มินัลของเครื่องที่จะเพิ่ม ใช้ได้กับ macOS, Linux และ WSL ข้อไหนทำแล้วให้ข้าม", "Do this in a terminal on the machine you are adding. Works on macOS, Linux and WSL. Skip what is already done")}</p>
    <Steps>
      <li>{t(`ดูว่ามี Node.js 22 ขึ้นไป และ ${a.name} แล้ว`, `Check for Node.js 22 or newer, and ${a.name}`)}<Cmd text={`node -v && ${a.command} --version`} />
        <p className="mt-1 text-[15px] text-muted-foreground">{t("ถ้ายังไม่มี", "If missing:")} <a className="underline underline-offset-3" href="https://nodejs.org/en/download" target="_blank" rel="noreferrer">{t("ติดตั้ง Node.js", "install Node.js")}</a> <a className="ml-3 underline underline-offset-3" href={a.install} target="_blank" rel="noreferrer">{t(`ติดตั้ง ${a.name}`, `install ${a.name}`)}</a></p></li>
      <li>{t("ติดตั้ง AI-DLC ครั้งเดียวต่อเครื่อง", "Install AI-DLC, once per machine")}<Cmd text="curl -fsSL https://github.com/awslabs/aidlc-workflows/releases/latest/download/install.sh | sh" />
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

function Connect({ code, busy, onNew }: { code: string; busy: boolean; onNew: () => void }) {
  const [expired, setExpired] = useState(false), url = window.location.origin;
  useEffect(() => { const x = setTimeout(() => setExpired(true), CODE_MS); return () => clearTimeout(x); }, []);
  if (expired) return <div><p>{t("รหัสหมดอายุแล้ว", "The code has expired")}</p><BigButton className="mt-3" disabled={busy} onClick={onNew}>{t("ขอคำสั่งใหม่", "Get a new command")}</BigButton></div>;
  return <>
    <div><p>{t("รันคำสั่งนี้ในโฟลเดอร์โปรเจกต์ที่มี aidlc/ แล้วเปิดเทอร์มินัลทิ้งไว้ คำสั่งนี้ติดตั้งตัวเชื่อมและจับคู่ให้เลย", "Run this in the project folder that has aidlc/, and keep the terminal open. It installs the connector and pairs the machine")}</p>
      <Cmd text={`curl -fsSL ${url}/connector.mjs --create-dirs -o ${CONNECTOR} && node ${CONNECTOR} start --url ${url} --code ${code}`} />
      <p className="mt-1 text-[15px] text-muted-foreground">{t("รหัสใช้ได้ครั้งเดียว ภายใน 10 นาที", "The code works once, for 10 minutes")}</p></div>
    {["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) && <p className="text-wait">{t("ที่อยู่เว็บตอนนี้ใช้ได้เฉพาะเครื่องที่รันเว็บ ถ้าจะเพิ่มเครื่องอื่น ให้เปิดเว็บด้วยที่อยู่ที่เครื่องนั้นเข้าถึงได้ก่อน", "This web address only works on the machine that runs awflow. To add another machine, open awflow at an address that machine can reach")}</p>}
    <p role="status" className="text-muted-foreground">{t("กำลังรอเครื่อง หน้านี้จะไปต่อเองเมื่อเชื่อมสำเร็จ", "Waiting for the machine. This page moves on by itself once it connects")}</p>
  </>;
}

function Verify({ m, agent, planned, stages }: { m: MachineItem; agent: Agent; planned: boolean; stages: string }) {
  const a = AGENTS[agent];
  return <>
    <ul className="grid gap-3" aria-live="polite">
      <Result ok text={t(`จับคู่กับ ${m.name} แล้ว`, `Paired with ${m.name}`)} />
      <Result ok={m.online} text={m.online ? t("ตัวเชื่อมติดต่อเว็บอยู่", "The connector is in contact") : t("ตัวเชื่อมยังไม่ติดต่อมา", "The connector is not in contact")}>{!m.online && <>{t("ดูข้อความในเทอร์มินัล หรือรันอีกครั้งในโฟลเดอร์โปรเจกต์", "Check the terminal, or run this again in the project folder")}<Cmd text={`node ${CONNECTOR} start`} /></>}</Result>
      <Result ok={!!m.aidlcVersion} text={m.aidlcVersion ? t(`พบ AI-DLC ${m.aidlcVersion} ในโปรเจกต์`, `Found AI-DLC ${m.aidlcVersion} in the project`) : t("ยังไม่พบ AI-DLC ในโปรเจกต์", "AI-DLC not found in the project yet")}>{!m.aidlcVersion && <>{t("รันในโฟลเดอร์โปรเจกต์", "Run this in the project folder")}<Cmd text={`aidlc config --harness ${agent} && aidlc doctor`} /></>}</Result>
      <Result ok={!!m.workId} text={m.workId ? t("พบแชตของ agent บนเครื่องนี้", "Found the agent's chat on this machine") : t("ยังไม่พบแชตของ agent เริ่มงานแรกเพื่อตรวจข้อนี้", "No agent chat yet. Start the first piece of work to check this")}>
        {m.workId ? <Link href={`/works/${m.workId}`} className="underline underline-offset-3">{t("เปิดดูงาน", "Open the work")}</Link> : <>
          {planned && <p>{t("โปรเจกต์นี้เลือกขั้นไว้บนเว็บ ให้", "This project has its stages chosen on the web.")} <Link href={stages} className="underline underline-offset-3">{t("นำแผนลงโปรเจกต์ก่อน", "Put the plan into the project first")}</Link></p>}
          <p>{t(`เปิดเทอร์มินัลอีกหน้าต่างในโฟลเดอร์โปรเจกต์ เปิด ${a.name} แล้วพิมพ์`, `Open another terminal in the project folder, start ${a.name} and type`)}</p><Cmd text={`${a.start} ${planned ? "--scope awflow " : ""}"${t("สิ่งที่อยากทำ", "what you want built")}"`} /></>}
      </Result>
    </ul>
    <div><p>{t("ครั้งต่อไป เปิดตัวเชื่อมด้วยคำสั่งนี้ในโฟลเดอร์เดิม", "Next time, start the connector with this in the same folder")}</p><Cmd text={`node ${CONNECTOR} start`} /></div>
  </>;
}
function Result({ ok, text, children }: { ok: boolean; text: string; children?: React.ReactNode }) {
  return <li className="border-b pb-3"><div className="flex gap-4"><span className="min-w-0 flex-1 font-medium">{text}</span><Pill text={ok ? t("ผ่าน", "OK") : t("รอ", "Waiting")} tone={ok ? "ok" : "wait"} /></div>{children && <div className="mt-1 text-muted-foreground [&_code]:text-foreground">{children}</div>}</li>;
}
