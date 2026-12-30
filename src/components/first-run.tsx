"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Empty, PageHead } from "@/components/bits";
import { Field } from "@/components/login-form";
import { api, post } from "@/lib/api";
import type { Me } from "@/lib/types";
import { t } from "@/lib/i18n";

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/me"), refetchInterval: false });

export function FirstRun() {
  const me = useMe();
  if (me.data && !me.data.isAdmin) return <Empty title={t("คุณยังไม่ได้อยู่ในโปรเจกต์ใด", "You are not in any project yet")}>{t("ขอให้ผู้ดูแลเพิ่มชื่อคุณในหน้าสิทธิ์และเครื่อง", "Ask an admin to add you in Access and machines")}</Empty>;
  return <><PageHead title={t("เพิ่มโปรเจกต์แรก", "Add your first project")} /><AddProject /></>;
}
export function AddProject() {
  const router = useRouter(), qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try { const to = await fn(); await qc.invalidateQueries(); router.push(to); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="grid max-w-sm gap-8">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get("name"); void run(async () => `/settings/${(await post<{ id: string }>("/projects", { name })).id}/machine`); }}>
        <Field name="name" label={t("ชื่อโปรเจกต์", "Project name")} maxLength={80} />
        <BigButton type="submit" disabled={busy}>{t("เพิ่ม แล้วไปเพิ่มเครื่อง", "Add, then connect a machine")}</BigButton>
      </form>
      <div>
        <p className="text-muted-foreground">{t("อยากดูหน้าจอก่อน ใช้งานสมมติ 3 งาน ไม่มี agent มารับ", "Want to look around first? Use 3 made-up pieces of work with no agent")}</p>
        <BigButton variant="outline" className="mt-2" disabled={busy} onClick={() => run(async () => { await post("/projects/demo"); return "/"; })}>{t("เพิ่มโปรเจกต์ตัวอย่าง", "Add sample project")}</BigButton>
      </div>
    </div>
  );
}
