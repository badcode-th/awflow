"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { cn } from "cn";
import { BigButton, Choose, Empty, LinkButton, Load, PageHead, Pill } from "@/components/bits";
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

const STEPS = [t("เลือกเครื่องและ agent", "Machine and agent"), t("เปิด agent", "Open the agent"), t("เชื่อมเครื่อง", "Connect"), t("ตรวจว่าใช้ได้", "Check it works")];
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
          <p>{t("ทำบนเครื่องที่จะเพิ่ม ที่เหลือ agent ทำให้", "Do this on the machine you are adding. The agent does the rest")}</p>
          <AgentOpen agent={agent} />
          <details><summary className="w-fit cursor-pointer text-muted-foreground">{t("เตรียมเองในเทอร์มินัล", "Prepare it in a terminal instead")}</summary><div className="grid gap-4 pt-4"><AgentSetup agent={agent} /></div></details>
          <div className="flex flex-wrap gap-3"><BigButton disabled={getCode.isPending || !owner} onClick={() => getCode.mutate(owner)}>{t("เปิดแล้ว ขอข้อความให้ agent", "It is open, get the message for the agent")}</BigButton><BigButton variant="outline" onClick={() => setUrl({ step: null })}>{t("ย้อนกลับ", "Back")}</BigButton></div>
        </>}
        {step === 3 && <>
          {pair && pair.machineId === machineId ? <Connect key={pair.code} code={pair.code} agent={agent} busy={getCode.isPending} onNew={() => getCode.mutate(owner)} />
            : <div><p>{t("รหัสเดิมแสดงซ้ำไม่ได้ ขอใหม่ได้เลย", "The earlier code cannot be shown again. Get a new one")}</p><BigButton className="mt-3" disabled={getCode.isPending || !owner} onClick={() => getCode.mutate(owner)}>{t("ขอข้อความใหม่", "Get a new message")}</BigButton></div>}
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

function Connect({ code, agent, busy, onNew }: { code: string; agent: Agent; busy: boolean; onNew: () => void }) {
  const [expired, setExpired] = useState(false), url = window.location.origin;
  useEffect(() => { const x = setTimeout(() => setExpired(true), CODE_MS); return () => clearTimeout(x); }, []);
  if (expired) return <div><p>{t("รหัสหมดอายุแล้ว", "The code has expired")}</p><BigButton className="mt-3" disabled={busy} onClick={onNew}>{t("ขอข้อความใหม่", "Get a new message")}</BigButton></div>;
  return <>
    <div><AskAgent text={askConnect(url, code, AGENTS[agent], agent)} label={t("ข้อความเชื่อมเครื่อง", "the connect message")} command={connectCommand(url, code)} />
      <p className="mt-1 text-[15px] text-muted-foreground">{t("agent จะขออนุญาตก่อนรันแต่ละคำสั่ง อ่านแล้วกดอนุญาต รหัสใช้ได้ครั้งเดียว ภายใน 10 นาที", "The agent asks before it runs each command. Read it, then allow it. The code works once, for 10 minutes")}</p></div>
    {["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname) && <p className="text-wait">{t("ที่อยู่เว็บตอนนี้ใช้ได้เฉพาะเครื่องที่รันเว็บ ถ้าจะเพิ่มเครื่องอื่น ให้เปิดเว็บด้วยที่อยู่ที่เครื่องนั้นเข้าถึงได้ก่อน", "This web address only works on the machine that runs awflow. To add another machine, open awflow at an address that machine can reach")}</p>}
    <p role="status" className="text-muted-foreground">{t("กำลังรอเครื่อง หน้านี้จะไปต่อเองเมื่อเชื่อมสำเร็จ", "Waiting for the machine. This page moves on by itself once it connects")}</p>
  </>;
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
