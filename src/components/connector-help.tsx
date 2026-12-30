"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Pill } from "@/components/bits";
import { t } from "@/lib/i18n";

export const CONNECTOR = "~/.awflow/awflow.mjs";
export function Cmd({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  // เบราว์เซอร์ให้คัดลอกได้เฉพาะ https หรือ localhost ที่อื่นยังลากเลือกเองได้
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { toast.error(t("คัดลอกไม่ได้ ให้เลือกข้อความเอง", "Could not copy. Select the text instead")); } };
  return <div className="mt-1 flex items-start gap-2 rounded-sm bg-muted p-3"><code className="min-w-0 flex-1 font-mono text-sm wrap-anywhere select-all">{text}</code>
    {window.isSecureContext && <button type="button" onClick={copy} aria-label={t(`คัดลอก ${text}`, `Copy ${text}`)} className="-my-2 min-h-11 shrink-0 text-[15px] underline underline-offset-3 md:min-h-9">{copied ? t("คัดลอกแล้ว", "Copied") : t("คัดลอก", "Copy")}</button>}</div>;
}
export const OldConnector = ({ show }: { show: boolean }) => show ? <Pill text={t("ตัวเชื่อมรุ่นเก่า", "Old connector")} tone="wait" /> : null;

/** รุ่นเก่ายังใช้ได้ แต่ไม่ได้ของใหม่ การจับคู่เดิมไม่หาย */
export function UpdateConnector({ show }: { show: boolean }) {
  if (!show) return null;
  const url = window.location.origin;
  return <div className="py-3"><p>{t("อัปเดตตัวเชื่อม: ปิดตัวเดิม แล้วรันคำสั่งนี้ในโฟลเดอร์โปรเจกต์ ไม่ต้องจับคู่ใหม่", "To update the connector, stop it and run this in the project folder. No new pairing needed")}</p><Cmd text={`curl -fsSL ${url}/connector.mjs -o ${CONNECTOR} && node ${CONNECTOR} start`} /></div>;
}
