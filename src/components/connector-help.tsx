"use client";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "cn";
import { Pill } from "@/components/bits";
import { askUpdate, CONNECTOR, updateCommand } from "@/lib/agent-ask";
import { t } from "@/lib/i18n";

export { CONNECTOR };
export function Cmd({ text, label = text, chat }: { text: string; label?: string; /** ข้อความคุยกับ agent ไม่ใช่คำสั่ง */ chat?: boolean }) {
  const [copied, setCopied] = useState(false);
  // เบราว์เซอร์ให้คัดลอกได้เฉพาะ https หรือ localhost ที่อื่นยังลากเลือกเองได้
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { toast.error(t("คัดลอกไม่ได้ ให้เลือกข้อความเอง", "Could not copy. Select the text instead")); } };
  return <div className="mt-1 flex items-start gap-2 rounded-sm bg-muted p-3"><code className={cn("min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap select-all", chat ? "font-sans text-[15px]" : "font-mono text-sm")}>{text}</code>
    {window.isSecureContext && <button type="button" onClick={copy} aria-label={t(`คัดลอก ${label}`, `Copy ${label}`)} className="-my-2 min-h-11 shrink-0 text-[15px] underline underline-offset-3 md:min-h-9">{copied ? t("คัดลอกแล้ว", "Copied") : t("คัดลอก", "Copy")}</button>}</div>;
}
/** ข้อความให้ agent ทำแทน คำสั่งดิบพับไว้สำหรับคนที่อยากพิมพ์เอง */
export function AskAgent({ text, label, command }: { text: string; label: string; command?: string }) {
  return <div className="min-w-0"><p>{t("วางในแชตของ agent ที่เปิดอยู่ในโฟลเดอร์โปรเจกต์", "Paste this in the agent's chat, open in the project folder")}</p><Cmd chat text={text} label={label} />
    {command && <details className="mt-2"><summary className="w-fit cursor-pointer text-[15px] text-muted-foreground">{t("ทำเองในเทอร์มินัล", "Do it in a terminal instead")}</summary><Cmd text={command} /></details>}</div>;
}
export const OldConnector = ({ show }: { show: boolean }) => show ? <Pill text={t("ตัวเชื่อมรุ่นเก่า", "Old connector")} tone="wait" /> : null;

/** รุ่นเก่ายังใช้ได้ แต่ไม่ได้ของใหม่ การจับคู่เดิมไม่หาย */
export function UpdateConnector({ show }: { show: boolean }) {
  if (!show) return null;
  const url = window.location.origin;
  return <div className="py-3"><p className="font-medium">{t("อัปเดตตัวเชื่อม ไม่ต้องจับคู่ใหม่", "Update the connector. No new pairing needed")}</p><AskAgent text={askUpdate(url)} label={t("ข้อความอัปเดต", "the update message")} command={updateCommand(url)} /></div>;
}
