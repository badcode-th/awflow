import { t } from "@/lib/i18n";

const STEPS = [t("บันทึกแล้ว", "Saved"), t("ส่งเข้าแชตแล้ว", "Sent to chat"), t("agent รับแล้ว", "Agent has it")];

/** done คือจำนวนขั้นที่ผ่านแล้ว จากสถานะการส่ง */
export const deliveryStep = (status: string) => (status === "confirmed" ? 3 : status === "sent" ? 2 : status === "queued" || status === "held" ? 1 : 0);

export function DeliverySteps({ done }: { done: number }) {
  if (!done) return null;
  return (
    <ol className="mb-2 grid grid-cols-3 gap-1 text-sm" aria-label={t("ความคืบหน้าการส่งให้ agent", "Progress to the agent")}>
      {STEPS.map((label, i) => <li key={label} aria-current={i === done ? "step" : undefined} className={`border-t-4 pt-1 ${i < done ? "border-ok" : "text-muted-foreground"}`}>{label}</li>)}
    </ol>
  );
}
