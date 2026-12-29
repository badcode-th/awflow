"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { BigButton, Panel } from "@/components/bits";
import { Logo } from "@/components/logo";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { post } from "@/lib/api";

export function LoginForm({ first }: { first: boolean }) {
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const router = useRouter();
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true); setError("");
    try {
      await post(first ? "/auth/setup" : "/auth/login", data);
      router.replace("/"); router.refresh();
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-sm px-4 pt-[18vh] pb-10">
      <Panel>
        <Logo height={52} />
        <h1 className="mt-5 text-2xl font-semibold">{first ? "สร้างบัญชีผู้ดูแลคนแรก" : "เข้าสู่ระบบ"}</h1>
        {first && <p className="mt-1 text-muted-foreground">บัญชีนี้ใช้เพิ่มโปรเจกต์และเพิ่มคนในทีม</p>}
        <form onSubmit={submit} className="mt-6 grid gap-4">
          {first && <Field name="name" label="ชื่อที่แสดง" autoComplete="name" />}
          <Field name="username" label="ชื่อผู้ใช้" autoComplete="username" />
          <Field name="password" label={first ? "รหัสผ่าน อย่างน้อย 10 ตัว" : "รหัสผ่าน"} type="password" autoComplete={first ? "new-password" : "current-password"} />
          {error && <p role="alert" className="text-bad">{error}</p>}
          <BigButton type="submit" disabled={busy}>{first ? "สร้างบัญชี" : "เข้าสู่ระบบ"}</BigButton>
        </form>
      </Panel>
    </main>
  );
}
export function Field({ name, label, ...p }: { name: string; label: string } & React.ComponentProps<typeof Input>) {
  return <div className="grid gap-1.5"><Label htmlFor={name} className="text-base">{label}</Label><Input id={name} name={name} required className="h-11 text-base" {...p} /></div>;
}
