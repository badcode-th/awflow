"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Empty, Load, PageHead, Pill, TableBox, Two, ReadOnly } from "@/components/bits";
import { KindField } from "@/components/kind-field";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pager, UrlFind, useUrl } from "@/components/paged";
import { pageFrom } from "@/lib/pages";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMe } from "@/components/first-run";
import { api, post } from "@/lib/api";
import { fmtAt, fmtDay } from "@/lib/format";
import type { AccountItem, Paged } from "@/lib/types";
import { t } from "@/lib/i18n";

const SIZE = 25;
export default function Page() {
  const [url, setUrl] = useUrl(), page = pageFrom(url.get("page")), find = url.get("q") ?? "";
  const q = useQuery({ queryKey: ["users", find, page], placeholderData: keepPreviousData, queryFn: () => api<Paged<AccountItem>>(`/users?${new URLSearchParams({ q: find, page: String(page), size: String(SIZE) })}`) }), qc = useQueryClient();
  const [adding, setAdding] = useState(false), ro = !!useMe().data?.isAuditor;
  const add = useMutation({ mutationFn: (b: unknown) => post("/users", b), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setAdding(false); toast.success(t("สร้างบัญชีแล้ว", "Account created")); }, onSettled: () => qc.invalidateQueries() });
  return (
    <ReadOnly on={ro}>
      <PageHead title={t("บัญชีผู้ใช้", "Accounts")} action={<BigButton onClick={() => setAdding(true)}>{t("สร้างบัญชี", "Create account")}</BigButton>} />
      <UrlFind label={t("ค้นหาชื่อ ชื่อผู้ใช้ หรือโปรเจกต์", "Search name, username or project")} />
      <Load q={q}>{(d) => { const xs = d.items; return <div data-paged className={`scroll-mt-4 ${q.isPlaceholderData ? "opacity-60" : ""}`}>
        {!xs.length ? <Empty title={t("ไม่พบคนที่ค้นหา", "Nobody found")} /> : <TableBox><Table><TableHeader><TableRow><TableHead>{t("คน", "Person")}</TableHead><TableHead>{t("โปรเจกต์และบทบาท", "Projects and roles")}</TableHead><TableHead>{t("ใช้ล่าสุด", "Last used")}</TableHead></TableRow></TableHeader>
          <TableBody>{xs.map((u) => <TableRow key={u.id}>
            <TableCell><Two top={<Link href={`/people/${u.id}`} className="underline decoration-zinc-300 underline-offset-4">{u.name}</Link>} sub={`${u.username}${u.isAdmin ? t(" (ผู้ดูแลระบบ)", " (system admin)") : u.isAuditor ? t(" (ผู้ตรวจสอบ)", " (auditor)") : ""}`} /></TableCell>
            <TableCell className="min-w-56">{u.projects.length ? <>{u.projects.slice(0, 3).map((p) => <div key={p.id}>{p.name} <span className="text-muted-foreground">{p.roles.join(", ") || (p.isAdmin ? t("ผู้ดูแล", "Admin") : t("ดูได้อย่างเดียว", "Can only view"))}</span></div>)}{u.projects.length > 3 && <Link href={`/people/${u.id}?tab=work`} className="text-[15px] underline underline-offset-3">{t(`อีก ${u.projects.length - 3} โปรเจกต์`, `${u.projects.length - 3} more`)}</Link>}</> : <span className="text-muted-foreground">{u.isAuditor ? t("ดูได้ทุกโปรเจกต์", "Can view every project") : t("ยังไม่อยู่ในโปรเจกต์ใด", "Not in any project")}</span>}</TableCell>
            <TableCell className="whitespace-nowrap!">{u.disabledAt ? <Pill text={t("ปิดบัญชีแล้ว", "Account disabled")} tone="plain" /> : u.lastSeenAt ? fmtAt(u.lastSeenAt) : t("ยังไม่เคยเข้า", "Never signed in")}{!u.disabledAt && u.expiresOn && <span className="block text-[15px] text-muted-foreground">{t("ใช้ได้ถึง", "Until")} {fmtDay(u.expiresOn)}</span>}</TableCell>
          </TableRow>)}</TableBody></Table></TableBox>}
        <Pager page={page} size={SIZE} total={d.total} onPage={(n) => setUrl({ page: n })} />
      </div>; }}</Load>
      <Dialog open={adding} onOpenChange={setAdding}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>{t("สร้างบัญชี", "Create account")}</DialogTitle><DialogDescription className="text-base">{t("ส่งรหัสผ่านนี้ให้เจ้าตัว แล้วให้เขาเปลี่ยนเองหลังเข้าครั้งแรก", "Give this password to them and ask them to change it after signing in")}</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); add.mutate({ ...Object.fromEntries(f), isAdmin: f.get("kind") === "admin", isAuditor: f.get("kind") === "auditor", expiresOn: f.get("expiresOn") || null, email: f.get("email") || null, emailOn: !!f.get("email") }); }}>
          <Field name="name" label={t("ชื่อที่แสดง", "Display name")} maxLength={60} /><Field name="username" label={t("ชื่อผู้ใช้", "Username")} maxLength={60} autoComplete="off" /><Field name="password" label={t("รหัสผ่าน อย่างน้อย 10 ตัว", "Password, at least 10 characters")} type="password" minLength={10} autoComplete="new-password" /><Field name="email" label={t("อีเมล เว้นว่างได้", "Email, optional")} type="email" maxLength={200} autoComplete="off" required={false} />
          <KindField value="member" /><Field name="expiresOn" label={t("ใช้ได้ถึงวันที่ เว้นว่างได้", "Works until, optional")} type="date" required={false} />
          <BigButton type="submit" disabled={add.isPending}>{t("สร้างบัญชี", "Create account")}</BigButton></form>
      </DialogContent></Dialog>
    </ReadOnly>
  );
}
