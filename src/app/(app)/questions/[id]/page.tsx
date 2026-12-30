"use client";
import { msg } from "@/lib/messages";
import Link from "next/link";
import { use, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, DemoTag, Load, Meta, PageHead, Panel, TextButton } from "@/components/bits";
import { Doc } from "@/components/markdown";
import { NextItem } from "@/components/next-item";
import { DeliverySteps, deliveryStep } from "@/components/delivery-steps";
import { Pick } from "@/components/pick";
import { Textarea } from "@/components/ui/textarea";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import { lang, t } from "@/lib/i18n";
import { people } from "@/lib/pick";
import { questionLabel, questionName, toAnswer } from "@/lib/questions";
import { join, stageName } from "@/lib/stages";
import type { AnswerInput, QuestionDetail } from "@/lib/types";

type Item = QuestionDetail["items"][number];
const NEEDS_TEXT = /^request changes$/i;
/** ปุ่มที่ AI-DLC บันทึกเป็นภาษาอังกฤษเสมอ แสดงคำไทยกำกับ */
const THAI: Record<string, string> = { "Looks correct": t("ถูกต้องแล้ว", "Looks correct"), "Request changes": t("ขอแก้ไข", "Changes requested"), "Guide me": t("ถามทีละข้อ", "Guide me"), "I'll edit the file": t("แก้ในไฟล์เอง", "I'll edit the file"), Chat: t("คุยกันในแชต", "Chat"), Approve: t("อนุมัติ", "Approved") };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const q = useQuery({ queryKey: ["question", id], queryFn: () => api<QuestionDetail>(`/questions/${id}`), refetchInterval: 3_000 });
  return <Load q={q}>{(d) => <Ask key={d.id} latest={d} />}</Load>;
}

function Ask({ latest }: { latest: QuestionDetail }) {
  // ค้างคำถามฉบับที่กำลังอ่านไว้ คำตอบจะได้ตรงกับสิ่งที่คนเห็น
  const [read, setRead] = useState(latest);
  const outdated = read.digest !== latest.digest;
  const q = outdated ? read : latest;
  const single = q.items.length === 1;
  return (
    <>
      <PageHead back={{ href: "/", label: t("งานของฉัน", "My work") }} title={<>{questionName(q.type)} {q.demo && <DemoTag />}</>}
        sub={<Meta><Link className="text-foreground underline underline-offset-3" href={`/works/${q.workId}`}>{q.work}</Link>{q.stage && <span>{join(t("ขั้น", "Stage"), stageName(q.stage))}</span>}{q.unit && <span>Unit {q.unit}</span>}<span>{t("ถามเมื่อ", "Asked")}{" "}{fmtAt(q.askedAt)}</span></Meta>} />
      <div className="grid max-w-3xl gap-8">
        {q.context && (single
          ? <Panel className="rounded-md border px-5 py-6 md:px-8"><h2 className="sr-only">{t("ข้อความจาก agent", "Message from the agent")}</h2><Doc text={q.context} /></Panel>
          : <details className="border-y"><summary className="min-h-11 cursor-pointer py-2.5">{t("ข้อความจาก agent ตอนที่ถาม", "What the agent said when it asked")}</summary><div className="pb-5"><Doc text={q.context} /></div></details>)}
        {outdated ? <Note title={t("คำถามเปลี่ยนไปแล้ว", "The question has changed")}>{t("อ่านฉบับใหม่ก่อน แล้วจึงตอบ", "Read the new version before you answer")}<BigButton className="mt-3" onClick={() => setRead(latest)}>{t("ดูคำถามใหม่", "Show new question")}</BigButton></Note>
          : !toAnswer(q) ? <Given q={q} /> : guideOption(q) ? <Start key={q.digest} q={q} /> : <Form key={q.digest} q={q} />}
        {!outdated && <Forward q={q} />}
      </div>
    </>
  );
}

/** AI-DLC ถามก่อนว่าจะตอบแบบไหน บนเว็บตอบได้ทีละข้อเท่านั้น จึงเหลือปุ่มเดียว คนยังเป็นคนกดเอง */
const guideOption = (q: QuestionDetail) => (q.type === "answer-mode" && q.items.length === 1 ? q.items[0].options.find((o) => o.label === "Guide me") : undefined);

function Start({ q }: { q: QuestionDetail }) {
  const qc = useQueryClient();
  const send = useMutation({ mutationFn: () => post(`/questions/${q.id}/answer`, { digest: q.digest, answers: [{ key: q.items[0].key, values: [guideOption(q)!.value], text: "" }] }), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  return (
    <div className="grid gap-3">
      <p>{t("agent เตรียมคำถามไว้แล้ว กดเริ่ม แล้วคำถามจะขึ้นมาที่นี่", "The agent has questions ready. Press start and they will appear here")}</p>
      <BigButton className="w-fit" disabled={send.isPending} onClick={() => send.mutate()}>{t("เริ่มตอบคำถาม", "Start answering")}</BigButton>
    </div>
  );
}

/** ขอให้คนที่รู้เรื่องมาตอบ ไม่ได้ให้สิทธิ์เพิ่ม เลือกได้เฉพาะคนที่ตอบได้อยู่แล้ว */
function Forward({ q }: { q: QuestionDetail }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false), [to, setTo] = useState(""), [note, setNote] = useState("");
  const send = useMutation({ mutationFn: () => post(`/questions/${q.id}/forward`, { userId: to, note }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setOpen(false); setTo(""); setNote(""); }, onSettled: () => qc.invalidateQueries() });
  const can = !q.closedAt && !q.answer && q.candidates.length > 0;
  if (!q.forwards.length && !can) return null;
  return (
    <div className="border-t pt-4">
      {q.forwards.map((f, i) => <p key={i} className="py-1">{t(`${f.from} ขอให้ ${f.to} ตอบ`, `${f.from} asked ${f.to} to answer`)} <span className="text-muted-foreground">{fmtAt(f.at)}</span>{f.note && <span className="block text-muted-foreground">{f.note}</span>}</p>)}
      {can && !open && <TextButton className="-ml-3" onClick={() => setOpen(true)}>{t("ให้คนอื่นตอบ", "Ask someone else to answer")}</TextButton>}
      {can && open && <form className="grid max-w-sm gap-3" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
        <Pick label={t("ใคร", "Who")} placeholder={t("เลือกคน", "Choose a person")} value={to} options={people(q.candidates)} onChange={setTo} />
        <label className="grid gap-1 text-[15px] text-muted-foreground">{t("ข้อความถึงเขา ไม่ใส่ก็ได้", "Note, optional")}<Textarea maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="min-h-20 text-base text-foreground" /></label>
        <div className="flex gap-3"><BigButton type="submit" disabled={!to || send.isPending}>{t("ส่ง", "Send")}</BigButton><BigButton type="button" variant="outline" onClick={() => setOpen(false)}>{t("ยกเลิก", "Cancel")}</BigButton></div></form>}
    </div>
  );
}

function Form({ q }: { q: QuestionDetail }) {
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<Record<string, AnswerInput>>(() => Object.fromEntries(q.items.map((i) => [i.key, { key: i.key, values: [], text: "" }])));
  const send = useMutation({ mutationFn: () => post(`/questions/${q.id}/answer`, { digest: q.digest, answers: q.items.map((i) => answers[i.key]) }), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const missing = q.items.filter((i) => { const a = answers[i.key]; return (!a.values.length && !a.text.trim()) || (a.values.some((v) => NEEDS_TEXT.test(v)) && !a.text.trim()); }).length;
  return (
    <form className="grid gap-8" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      {q.items.map((i, n) => <Field key={i.key} item={i} number={q.items.length > 1 ? n + 1 : null} value={answers[i.key]} onChange={(a) => setAnswers((all) => ({ ...all, [i.key]: a }))} />)}
      <div className="grid gap-2">
        {!q.online && !q.demo && <p className="text-[15px] text-wait">{t("เครื่องออฟไลน์อยู่ ตอบได้เลย agent จะทำต่อเมื่อเครื่องกลับมา", "The machine is offline. You can answer now and the agent continues when it is back")}</p>}
        <div className="flex flex-wrap items-center gap-4"><BigButton type="submit" disabled={send.isPending || missing > 0}>{t("ส่งคำตอบ", "Send answer")}</BigButton>{missing > 0 && q.items.length > 1 && <span className="text-muted-foreground">{t("เหลืออีก", "Left:")}{" "}{missing}{" "}{t("ข้อ", "questions")}</span>}</div>
      </div>
    </form>
  );
}

function Field({ item, number, value, onChange }: { item: Item; number: number | null; value: AnswerInput; onChange: (a: AnswerInput) => void }) {
  const [other, setOther] = useState(!item.options.length);
  const pick = (v: string, on: boolean) => { if (!item.multi) setOther(false); onChange({ ...value, values: item.multi ? (on ? [...value.values, v] : value.values.filter((x) => x !== v)) : [v], text: item.multi || NEEDS_TEXT.test(v) ? value.text : "" }); };
  const wantsText = value.values.some((v) => NEEDS_TEXT.test(v)), kind = item.multi ? "checkbox" : "radio";
  const row = "flex min-h-11 cursor-pointer items-start gap-3 border-b py-2.5 has-checked:font-medium";
  const box = "mt-0.5 size-5 shrink-0 accent-foreground";
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-lg font-semibold">{number && `${number}. `}{item.title}</legend>
      {item.body && <div className="mb-2"><Doc text={item.body} /></div>}
      {item.multi && <p className="text-muted-foreground">{t("เลือกได้หลายข้อ", "Choose one or more")}</p>}
      {item.options.length > 0 && <div className="border-t">
        {item.options.map((o) => <label key={o.value} className={row}><input type={kind} name={item.key} className={box} checked={value.values.includes(o.value)} onChange={(e) => pick(o.value, e.target.checked)} /><span>{lang() === "th" && THAI[o.label] ? <>{THAI[o.label]} <span className="font-normal text-muted-foreground">{o.label}</span></> : o.label}</span></label>)}
        <label className={row}><input type={kind} name={item.key} className={box} checked={other} onChange={(e) => { setOther(e.target.checked); onChange({ ...value, values: item.multi ? value.values : [], text: e.target.checked ? value.text : "" }); }} /><span>{t("ตอบเอง", "Other answer")}</span></label>
      </div>}
      {(other || wantsText) && <div className="mt-3 grid gap-1"><label htmlFor={`t-${item.key}`} className="text-[15px] text-muted-foreground">{wantsText ? t("อยากให้แก้อะไร", "What should change") : t("คำตอบ", "Answer")}</label>
        <Textarea id={`t-${item.key}`} maxLength={4000} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} className="min-h-24 text-base" /></div>}
    </fieldset>
  );
}

function Given({ q }: { q: QuestionDetail }) {
  const qc = useQueryClient();
  const retry = useMutation({ mutationFn: () => post(`/answers/${q.answer!.id}/retry`), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const label = questionLabel(q), a = q.answer;
  return (
    <>
      <div aria-live="polite">
        {a && !q.demo && <DeliverySteps done={deliveryStep(a.status)} />}
        {a?.status === "failed" ? <Note title={label.text} bad>{msg(a.error ?? "")}<br />{t("คำตอบยังอยู่ ลองส่งอีกครั้ง หรือให้เจ้าของงานตอบในแชต", "Your answer is kept. Send it again, or ask the owner to answer in the chat")}{q.canAnswer && <BigButton className="mt-3" disabled={retry.isPending} onClick={() => retry.mutate()}>{t("ส่งอีกครั้ง", "Send again")}</BigButton>}</Note>
          : a?.chatOpen && q.online ? <Note title={label.text}>{a.behind ? t(`เครื่องตามหลัง remote ${a.behind} commit เมื่อ pull แล้วจะส่งคำตอบให้เอง`, `The machine is ${a.behind} commits behind. The answer is sent after a pull`) : t("แชตของงานนี้ยังเปิดอยู่ ปิดเมื่อไรจะส่งคำตอบให้เอง", "The chat for this work is still open. The answer is sent once it is closed")}{q.canAnswer && <BigButton variant="outline" className="mt-3 flex w-fit" disabled={retry.isPending} onClick={() => retry.mutate()}>{t("ส่งเลยโดยไม่รอ", "Send now")}</BigButton>}</Note>
          : a ? <Note title={label.text} ok={label.tone === "ok"}>{a.name}{" "}{t("ตอบเมื่อ", "answered")}{" "}{fmtAt(a.at)}{q.demo && a.status === "queued" && <><br />{t("นี่คือข้อมูลตัวอย่าง จึงไม่มีเครื่องมารับ", "This is sample data, so no machine will pick it up")}</>}<NextItem current={q.id} className="mt-3 flex w-fit" /></Note>
          : q.closedAt ? <Note title={t("คำถามนี้ปิดไปแล้ว", "This question is closed")}>{t("มีคนตอบในแชต หรือ agent ไม่ต้องใช้คำตอบแล้ว", "Someone answered in the chat, or the agent no longer needs it")}</Note>
          : <Note title={t("รอคนในโปรเจกต์ตอบ", "Waiting for someone in the project")}>{t("คุณอ่านได้ แต่ตอบไม่ได้ เพราะยังไม่มีบทบาทในโปรเจกต์นี้", "You can read this but not answer, because you have no role in this project")}</Note>}
      </div>
      <dl className="grid gap-5">{q.items.map((i, n) => { const g = q.given?.find((x) => x.key === i.key); return (
        <div key={i.key}><dt className="font-medium">{q.items.length > 1 && `${n + 1}. `}{i.title}</dt>
          {g && <dd className="whitespace-pre-line">{[...g.values.map((v) => i.options.find((o) => o.value === v)?.label ?? v), g.text].filter(Boolean).join("\n")}</dd>}</div>); })}</dl>
    </>
  );
}
function Note({ title, children, ok, bad }: { title: string; children: React.ReactNode; ok?: boolean; bad?: boolean }) {
  return <div><p className={`font-semibold ${ok ? "text-ok" : bad ? "text-bad" : ""}`}>{title}</p><div>{children}</div></div>;
}
