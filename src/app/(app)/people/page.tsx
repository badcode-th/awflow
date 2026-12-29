"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Empty, Load, PageHead, Pill, TableBox, Two } from "@/components/bits";
import { Field } from "@/components/login-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, post } from "@/lib/api";
import { fmtAt } from "@/lib/format";
import type { AccountItem } from "@/lib/types";

export default function Page() {
  const q = useQuery({ queryKey: ["users"], queryFn: () => api<AccountItem[]>("/users") }), qc = useQueryClient();
  const [find, setFind] = useState(""), [adding, setAdding] = useState(false);
  const add = useMutation({ mutationFn: (b: unknown) => post("/users", b), onError: (e) => { toast.error(e.message); }, onSuccess: () => { setAdding(false); toast.success("สร้างบัญชีแล้ว"); }, onSettled: () => qc.invalidateQueries() });
  const hit = (u: AccountItem) => `${u.name} ${u.username}`.toLowerCase().includes(find.trim().toLowerCase());
  return (
    <>
      <PageHead title="บัญชีผู้ใช้" action={<BigButton onClick={() => setAdding(true)}>สร้างบัญชี</BigButton>} />
      <Load q={q}>{(all) => { const xs = all.filter(hit); return <>
        <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="ค้นหา" aria-label="ค้นหาชื่อหรือชื่อผู้ใช้" className="h-11 max-w-sm text-base md:h-10" />
        {!xs.length ? <Empty title="ไม่พบคนที่ค้นหา" /> : <TableBox><Table><TableHeader><TableRow><TableHead>คน</TableHead><TableHead>โปรเจกต์และบทบาท</TableHead><TableHead>ใช้ล่าสุด</TableHead></TableRow></TableHeader>
          <TableBody>{xs.map((u) => <TableRow key={u.id}>
            <TableCell><Two top={<Link href={`/people/${u.id}`} className="underline decoration-zinc-300 underline-offset-4">{u.name}</Link>} sub={`${u.username}${u.isAdmin ? " (ผู้ดูแลระบบ)" : ""}`} /></TableCell>
            <TableCell className="min-w-56">{u.projects.length ? u.projects.map((p) => <div key={p.id}>{p.name} <span className="text-muted-foreground">{p.roles.join(", ") || (p.isAdmin ? "ผู้ดูแล" : "ดูได้อย่างเดียว")}</span></div>) : <span className="text-muted-foreground">ยังไม่อยู่ในโปรเจกต์ใด</span>}</TableCell>
            <TableCell className="whitespace-nowrap!">{u.disabledAt ? <Pill text="ปิดบัญชีแล้ว" tone="plain" /> : u.lastSeenAt ? fmtAt(u.lastSeenAt) : "ยังไม่เคยเข้า"}</TableCell>
          </TableRow>)}</TableBody></Table></TableBox>}
      </>; }}</Load>
      <Dialog open={adding} onOpenChange={setAdding}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle>สร้างบัญชี</DialogTitle><DialogDescription className="text-base">ส่งรหัสผ่านนี้ให้เจ้าตัว แล้วให้เขาเปลี่ยนเองหลังเข้าครั้งแรก</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); add.mutate({ ...Object.fromEntries(f), isAdmin: f.has("isAdmin") }); }}>
          <Field name="name" label="ชื่อที่แสดง" maxLength={60} /><Field name="username" label="ชื่อผู้ใช้" maxLength={60} autoComplete="off" /><Field name="password" label="รหัสผ่าน อย่างน้อย 10 ตัว" type="password" minLength={10} autoComplete="new-password" />
          <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="isAdmin" className="size-5 accent-foreground" />เป็นผู้ดูแลระบบ</label>
          <BigButton type="submit" disabled={add.isPending}>สร้างบัญชี</BigButton></form>
      </DialogContent></Dialog>
    </>
  );
}
