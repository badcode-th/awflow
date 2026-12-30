"use client";
import { useState } from "react";
import { toast } from "sonner";
import { BigButton, Head, PageHead, Panel } from "@/components/bits";
import { Delegations } from "@/components/delegations";
import { Field } from "@/components/login-form";
import { MyMachines } from "@/components/my-machines";
import { MyMail } from "@/components/my-mail";
import { Tabs, useTab } from "@/components/paged";
import { useMe } from "@/components/first-run";
import { TwoStep } from "@/components/two-step";
import { post } from "@/lib/api";
import { t } from "@/lib/i18n";

export default function Page() {
  const [tab, setTab] = useTab(["work", "security", "mail"]), me = useMe();
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, b = Object.fromEntries(new FormData(form));
    if (b.next !== b.again) { setError(t("รหัสผ่านใหม่สองช่องไม่ตรงกัน", "The two new passwords do not match")); return; }
    setBusy(true); setError("");
    try {
      const { ended } = await post<{ ended: number }>("/me/password", { current: b.current, next: b.next });
      form.reset(); toast.success(ended ? t(`เปลี่ยนรหัสผ่านแล้ว และออกจากระบบที่อื่น ${ended} ที่`, `Password changed. Signed out in ${ended} other places`) : t("เปลี่ยนรหัสผ่านแล้ว", "Password changed"));
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHead title={t("บัญชีของฉัน", "My account")} />
      <Tabs label={t("ส่วนของหน้านี้", "Sections")} value={tab} onChange={setTab} tabs={[["work", t("เครื่องและการมอบอำนาจ", "Machines and delegation")], ["security", t("รหัสผ่านและความปลอดภัย", "Password and security")], ...(me.data?.mailAvailable ? [["mail", t("อีเมล", "Email")] as const] : [])]} />
      {tab === "work" && <><MyMachines /><Delegations /></>}
      {/* ซ่อนแทนการเอาออก รหัสสำรองที่แสดงครั้งเดียวจะได้ไม่หายเมื่อสลับส่วน */}
      <div hidden={tab !== "security"} className="space-y-8">
      <Panel><Head title={t("เปลี่ยนรหัสผ่าน", "Change password")} />
      <form onSubmit={submit} className="mt-4 grid max-w-sm gap-4">
        <Field name="current" label={t("รหัสผ่านปัจจุบัน", "Current password")} type="password" autoComplete="current-password" />
        <Field name="next" label={t("รหัสผ่านใหม่ อย่างน้อย 10 ตัว", "New password, at least 10 characters")} type="password" minLength={10} autoComplete="new-password" />
        <Field name="again" label={t("รหัสผ่านใหม่อีกครั้ง", "New password again")} type="password" autoComplete="new-password" />
        {error && <p role="alert" className="text-bad">{error}</p>}
        <BigButton type="submit" className="justify-self-start" disabled={busy}>{t("เปลี่ยนรหัสผ่าน", "Change password")}</BigButton>
      </form></Panel>
      <TwoStep /></div>
      {tab === "mail" && <MyMail />}
    </>
  );
}
