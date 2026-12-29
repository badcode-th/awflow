import { Pill } from "@/components/bits";
import { t } from "@/lib/i18n";

export const CONNECTOR = "~/.awflow/awflow.mjs";
export const Cmd = ({ text }: { text: string }) => <code className="mt-1 block rounded-sm bg-muted p-3 font-mono text-sm wrap-anywhere select-all">{text}</code>;
export const OldConnector = ({ show }: { show: boolean }) => show ? <Pill text={t("ตัวเชื่อมรุ่นเก่า", "Old connector")} tone="wait" /> : null;

/** รุ่นเก่ายังใช้ได้ แต่ไม่ได้ของใหม่ การจับคู่เดิมไม่หาย */
export function UpdateConnector({ show }: { show: boolean }) {
  if (!show) return null;
  const url = window.location.origin;
  return <div className="py-3"><p>{t("อัปเดตตัวเชื่อม: ปิดตัวเดิม แล้วรันคำสั่งนี้ในโฟลเดอร์โปรเจกต์ ไม่ต้องจับคู่ใหม่", "To update the connector, stop it and run this in the project folder. No new pairing needed")}</p><Cmd text={`curl -fsSL ${url}/connector.mjs -o ${CONNECTOR} && node ${CONNECTOR} start`} /></div>;
}
