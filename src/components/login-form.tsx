"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BigButton, Panel } from "@/components/bits";
import { Logo } from "@/components/logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lang, switchLang, t } from "@/lib/i18n";
import { ApiError, post } from "@/lib/api";

export function LoginForm({ first }: { first: boolean }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [step, setStep] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try {
      await post(first ? "/auth/setup" : "/auth/login", data);
      router.replace("/"); router.refresh();
    } catch (err) {
      const ask = err instanceof ApiError && err.code === "totp" && !step;
      if (ask) setStep(true); else setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-sm px-4 pt-[18vh] pb-10">
      <Panel>
        <Logo height={52} />
        <h1 className="mt-5 text-2xl font-semibold">{first ? t("สร้างบัญชีผู้ดูแลคนแรก", "Create the first admin") : t("เข้าสู่ระบบ", "Sign in")}</h1>
        {first && <p className="mt-1 text-muted-foreground">{t("บัญชีนี้ใช้เพิ่มโปรเจกต์และเพิ่มคนในทีม", "This account adds projects and people")}</p>}
        <form onSubmit={submit} className="mt-6 grid gap-4">
          {first && <Field name="name" label={t("ชื่อที่แสดง", "Display name")} autoComplete="name" />}
          <Field name="username" label={t("ชื่อผู้ใช้", "Username")} autoComplete="username" />
          <Field name="password" label={first ? t("รหัสผ่าน อย่างน้อย 10 ตัว", "Password, at least 10 characters") : t("รหัสผ่าน", "Password")} type="password" autoComplete={first ? "new-password" : "current-password"} />
          {step && <Field name="code" label={t("รหัส 6 หลักจากแอปยืนยันตัวตน หรือรหัสสำรอง", "6-digit code from your authenticator app, or a recovery code")} autoComplete="one-time-code" autoFocus maxLength={40} />}
          {error && <p role="alert" className="text-bad">{error}</p>}
          <BigButton type="submit" disabled={busy}>{first ? t("สร้างบัญชี", "Create account") : t("เข้าสู่ระบบ", "Sign in")}</BigButton>
        </form>
        <button type="button" onClick={switchLang} className="mt-4 min-h-11 text-muted-foreground underline underline-offset-3">{lang() === "th" ? "English" : "ไทย"}</button>
      </Panel>
    </main>
  );
}
export function Field({ name, label, ...p }: { name: string; label: string } & React.ComponentProps<typeof Input>) {
  return <div className="grid gap-1.5"><Label htmlFor={name} className="text-base">{label}</Label><Input id={name} name={name} required className="h-11 text-base" {...p} /></div>;
}
