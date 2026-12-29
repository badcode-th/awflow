"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { renderSVG } from "uqr";
import { BigButton, Head, Load, Panel } from "@/components/bits";
import { Field } from "@/components/login-form";
import { api, post } from "@/lib/api";
import type { TotpState } from "@/lib/types";
import { t } from "@/lib/i18n";

/** ยืนยันตัวตนสองชั้นด้วยแอปในมือถือ */
export function TwoStep() {
  const q = useQuery({ queryKey: ["totp"], queryFn: () => api<TotpState>("/me/totp") }), qc = useQueryClient();
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null), [codes, setCodes] = useState<string[] | null>(null);
  const done = { onError: (e: Error) => { toast.error(e.message); } };
  const start = useMutation({ ...done, mutationFn: (password: string) => post<{ secret: string; uri: string }>("/me/totp", { password }), onSuccess: setSetup });
  const confirm = useMutation({ ...done, mutationFn: (code: string) => api<{ recoveryCodes: string[] }>("/me/totp", { method: "PUT", body: { code } }), onSuccess: (r) => { setCodes(r.recoveryCodes); setSetup(null); qc.invalidateQueries({ queryKey: ["totp"] }); } });
  const off = useMutation({ ...done, mutationFn: (body: object) => api("/me/totp", { method: "DELETE", body }), onSuccess: () => { toast.success(t("ปิดการยืนยันสองชั้นแล้ว", "Two-step sign-in is off")); qc.invalidateQueries({ queryKey: ["totp"] }); } });
  const submit = (fn: (f: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); fn(new FormData(e.currentTarget)); };
  return (
    <Panel><Head title={t("ยืนยันตัวตนสองชั้น", "Two-step sign-in")} />
      {codes ? <div className="grid max-w-md gap-3 pt-4">
        <p>{t("เปิดใช้แล้ว เก็บรหัสสำรองนี้ไว้ ใช้เข้าได้รหัสละครั้งเมื่อไม่มีมือถือ จะไม่แสดงอีก", "It is on. Keep these recovery codes. Each works once when you do not have your phone. They are not shown again")}</p>
        <ul className="grid grid-cols-2 gap-x-6 border-y py-3 font-mono">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <div className="flex flex-wrap gap-3"><BigButton variant="outline" onClick={() => navigator.clipboard.writeText(codes.join("\n")).then(() => toast.success(t("คัดลอกแล้ว", "Copied")), () => toast.error(t("คัดลอกไม่ได้ เลือกข้อความเอง", "Could not copy. Select the text instead")))}>{t("คัดลอก", "Copy")}</BigButton><BigButton onClick={() => { setCodes(null); qc.invalidateQueries(); }}>{t("เก็บแล้ว", "I saved them")}</BigButton></div>
      </div> : setup ? <form className="grid max-w-sm gap-4 pt-4" onSubmit={submit((f) => confirm.mutate(String(f.get("code"))))}>
        <p>{t("สแกนด้วยแอปยืนยันตัวตน แล้วใส่รหัส 6 หลักที่แอปแสดง", "Scan this with an authenticator app, then enter the 6-digit code it shows")}</p>
        <div role="img" aria-label={t("คิวอาร์โค้ดสำหรับแอปยืนยันตัวตน", "QR code for the authenticator app")} className="w-48 bg-white p-2" dangerouslySetInnerHTML={{ __html: renderSVG(setup.uri) }} />
        <p className="text-[15px] text-muted-foreground">{t("สแกนไม่ได้ ให้พิมพ์รหัสนี้ในแอป", "Cannot scan? Type this key in the app")}<span className="block font-mono wrap-anywhere text-foreground">{setup.secret}</span></p>
        <Field name="code" label={t("รหัส 6 หลัก", "6-digit code")} inputMode="numeric" autoComplete="one-time-code" maxLength={6} />
        <div className="flex gap-3"><BigButton type="submit" disabled={confirm.isPending}>{t("เปิดใช้", "Turn on")}</BigButton><BigButton variant="outline" onClick={() => setSetup(null)}>{t("ยกเลิก", "Cancel")}</BigButton></div>
      </form> : <Load q={q}>{(s) => s.enabled ? <form className="grid max-w-sm gap-4 pt-4" onSubmit={submit((f) => off.mutate({ password: f.get("password"), code: f.get("code") }))}>
        <p>{t(`เปิดอยู่ เหลือรหัสสำรอง ${s.recoveryLeft} รหัส`, `On. ${s.recoveryLeft} recovery codes left`)}</p>
        <details><summary className="min-h-11 cursor-pointer py-2.5 underline underline-offset-3">{t("ปิดการยืนยันสองชั้น", "Turn off")}</summary><div className="grid gap-4 pt-2">
          <Field name="password" id="totp-password" label={t("รหัสผ่าน", "Password")} type="password" autoComplete="current-password" /><Field name="code" label={t("รหัส 6 หลัก หรือรหัสสำรอง", "6-digit code, or a recovery code")} autoComplete="one-time-code" maxLength={40} />
          <BigButton type="submit" variant="outline" className="justify-self-start text-bad" disabled={off.isPending}>{t("ปิด", "Turn off")}</BigButton></div></details>
      </form> : !s.available ? <p className="py-2 text-muted-foreground">{t("ยังใช้ไม่ได้ ผู้ดูแลเซิร์ฟเวอร์ต้องตั้ง AWFLOW_SECRET ก่อน", "Not available yet. Whoever runs the server must set AWFLOW_SECRET first")}</p>
        : <form className="grid max-w-sm gap-4 pt-4" onSubmit={submit((f) => start.mutate(String(f.get("password"))))}>
          <p className="text-muted-foreground">{t("นอกจากรหัสผ่าน ต้องใส่รหัสจากมือถือทุกครั้งที่เข้า", "Besides your password, you enter a code from your phone each time you sign in")}</p>
          <Field name="password" id="totp-password" label={t("รหัสผ่านปัจจุบัน", "Current password")} type="password" autoComplete="current-password" />
          <BigButton type="submit" className="justify-self-start" disabled={start.isPending}>{t("เริ่มตั้งค่า", "Set up")}</BigButton>
        </form>}</Load>}
    </Panel>
  );
}
