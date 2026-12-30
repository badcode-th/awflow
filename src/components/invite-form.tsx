"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BigButton, Panel } from "@/components/bits";
import { Field } from "@/components/login-form";
import { Logo } from "@/components/logo";
import { lang, switchLang, t } from "@/lib/i18n";
import { post } from "@/lib/api";

type Invite = { project: { name: string }; invitedName: string; roles: string[]; usernameSuggestion: string };

export function InviteForm({ signedInAs }: { signedInAs: string | null }) {
  const [token, setToken] = useState(""), [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const router = useRouter();
  useEffect(() => {
    if (signedInAs) return;
    // token อยู่หลัง # จึงไม่ถูกส่งไปกับ URL และไม่ติดใน log
    const load = async () => {
      const value = window.location.hash.slice(1);
      try {
        if (!value) throw new Error(t("ลิงก์เชิญไม่ครบ ขอลิงก์จากผู้ดูแลอีกครั้ง", "This invite link is incomplete. Ask your admin for it again"));
        const found = await post<Invite>("/invites/lookup", { token: value });
        setToken(value); setInvite(found); setError("");
      } catch (err) { setInvite(null); setError((err as Error).message); }
    };
    void load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [signedInAs]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as { username: string; password: string };
    setBusy(true); setError("");
    try {
      await post("/invites/accept", { token, ...data });
    } catch (err) { setError((err as Error).message); setBusy(false); return; }
    // บัญชีสร้างแล้ว ถ้าเข้าอัตโนมัติไม่ได้ให้ไปหน้าเข้าสู่ระบบ
    try { await post("/auth/login", data); router.replace("/"); } catch { router.replace("/login"); }
    router.refresh();
  }
  return (
    <main className="mx-auto min-h-dvh w-full max-w-sm px-4 pt-[14vh] pb-10">
      <Panel>
        <Logo height={52} />
        {signedInAs ? <>
          <h1 className="mt-5 text-2xl font-semibold">{t("คุณเข้าสู่ระบบอยู่แล้ว", "You are already signed in")}</h1>
          <p className="mt-2">{t(`ตอนนี้คุณคือ ${signedInAs} ลิงก์เชิญใช้สร้างบัญชีใหม่เท่านั้น ถ้าจะเข้าโปรเจกต์ด้วยบัญชีนี้ ให้ผู้ดูแลเพิ่มคุณจากแท็บคน`, `You are ${signedInAs}. Invite links only create new accounts. To join with this account, ask an admin to add you from the People tab`)}</p>
          <Link href="/" className="mt-4 inline-flex min-h-11 items-center underline underline-offset-3">{t("ไปหน้างานของฉัน", "Go to My work")}</Link>
        </> : !invite ? (error ? <p role="alert" className="mt-5 text-bad">{error}</p> : <p className="mt-5 text-muted-foreground">{t("กำลังตรวจคำเชิญ", "Checking the invite")}</p>) : <>
          <h1 className="mt-5 text-2xl font-semibold">{t(`เข้าร่วม ${invite.project.name}`, `Join ${invite.project.name}`)}</h1>
          <p className="mt-1 text-muted-foreground">{invite.invitedName}{", "}{invite.roles.join(", ") || t("ดูได้อย่างเดียว", "Can only view")}</p>
          <form onSubmit={submit} className="mt-6 grid gap-4">
            <Field name="username" label={t("ชื่อผู้ใช้", "Username")} autoComplete="username" defaultValue={invite.usernameSuggestion} maxLength={60} />
            <Field name="password" label={t("ตั้งรหัสผ่าน อย่างน้อย 10 ตัว", "Set a password, at least 10 characters")} type="password" autoComplete="new-password" minLength={10} />
            {error && <p role="alert" className="text-bad">{error}</p>}
            <BigButton type="submit" disabled={busy}>{t("สร้างบัญชีและเข้าโปรเจกต์", "Create account and join")}</BigButton>
          </form>
        </>}
        <button type="button" onClick={switchLang} className="mt-4 block min-h-11 text-muted-foreground underline underline-offset-3">{lang() === "th" ? "English" : "ไทย"}</button>
      </Panel>
    </main>
  );
}
