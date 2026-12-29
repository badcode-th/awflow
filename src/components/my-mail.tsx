"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Check, Head, Panel } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { Field } from "@/components/login-form";
import { api, post } from "@/lib/api";
import { t } from "@/lib/i18n";

/** ไม่แสดงเลยถ้าเซิร์ฟเวอร์ยังไม่ได้ตั้งค่าส่งอีเมล */
export function MyMail() {
  const me = useMe(), qc = useQueryClient();
  const save = useMutation({ mutationFn: (body: object) => api("/me", { method: "PATCH", body }), onError: (e) => { toast.error(e.message); }, onSuccess: () => { toast.success(t("บันทึกแล้ว", "Saved")); }, onSettled: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  const test = useMutation({ mutationFn: () => post("/me/test-mail"), onError: (e) => { toast.error(e.message); }, onSuccess: () => { toast.success(t("ส่งแล้ว ดูในกล่องอีเมล", "Sent. Check your inbox")); } });
  const m = me.data;
  if (!m?.mailAvailable) return null;
  return (
    <Panel><Head title={t("แจ้งเตือนทางอีเมล", "Email notifications")} />
      <form key={m.email} className="grid max-w-sm gap-4 pt-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ email: String(new FormData(e.currentTarget).get("email")).trim() || null }); }}>
        <Field name="email" label={t("อีเมล", "Email")} type="email" required={false} defaultValue={m.email ?? ""} maxLength={200} autoComplete="email" />
        <BigButton type="submit" className="justify-self-start" disabled={save.isPending}>{t("บันทึก", "Save")}</BigButton>
      </form>
      {m.email && <div className="pt-2"><Check label={t("ส่งอีเมลเมื่อมีเรื่องถึงฉัน", "Email me when something needs me")} checked={m.emailOn} disabled={save.isPending} onChange={(emailOn) => save.mutate({ emailOn })} />
        <BigButton variant="outline" disabled={test.isPending} onClick={() => test.mutate()}>{t("ส่งอีเมลทดสอบ", "Send a test email")}</BigButton></div>}
    </Panel>
  );
}
