"use client";
import { useState } from "react";
import { toast } from "sonner";
import { BigButton, Head, PageHead, Panel } from "@/components/bits";
import { Delegations } from "@/components/delegations";
import { Field } from "@/components/login-form";
import { MyMachines } from "@/components/my-machines";
import { post } from "@/lib/api";

export default function Page() {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, b = Object.fromEntries(new FormData(form));
    if (b.next !== b.again) { setError("รหัสผ่านใหม่สองช่องไม่ตรงกัน"); return; }
    setBusy(true); setError("");
    try {
      const { ended } = await post<{ ended: number }>("/me/password", { current: b.current, next: b.next });
      form.reset(); toast.success(ended ? `เปลี่ยนรหัสผ่านแล้ว และออกจากระบบที่อื่น ${ended} ที่` : "เปลี่ยนรหัสผ่านแล้ว");
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <PageHead title="บัญชีของฉัน" />
      <MyMachines />
      <Delegations />
      <Panel><Head title="เปลี่ยนรหัสผ่าน" />
      <form onSubmit={submit} className="mt-4 grid max-w-sm gap-4">
        <Field name="current" label="รหัสผ่านปัจจุบัน" type="password" autoComplete="current-password" />
        <Field name="next" label="รหัสผ่านใหม่ อย่างน้อย 10 ตัว" type="password" minLength={10} autoComplete="new-password" />
        <Field name="again" label="รหัสผ่านใหม่อีกครั้ง" type="password" autoComplete="new-password" />
        {error && <p role="alert" className="text-bad">{error}</p>}
        <BigButton type="submit" className="justify-self-start" disabled={busy}>เปลี่ยนรหัสผ่าน</BigButton>
      </form></Panel>
    </>
  );
}
