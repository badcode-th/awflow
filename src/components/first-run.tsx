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

type Preset = { id: string; name: string; description: string; recommended: boolean; forbidden: boolean };

export const useMe = () => useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/me"), refetchInterval: false });

export function FirstRun() {
  const me = useMe();
  if (me.data && !me.data.isAdmin) return <Empty title={t("คุณยังไม่ได้อยู่ในโปรเจกต์ใด", "You are not in any project yet")}>{t("ขอให้ผู้ดูแลโปรเจกต์เพิ่มคุณในตั้งค่าโปรเจกต์", "Ask a project admin to add you in Project settings")}</Empty>;
  return <><PageHead title={t("เพิ่มโปรเจกต์แรก", "Add your first project")} /><AddProject /></>;
}
export function AddProject() {
  const router = useRouter(), qc = useQueryClient();
  const [busy, setBusy] = useState(false), [chosen, setChosen] = useState("small");
  const presets = useQuery({ queryKey: ["rule-presets"], queryFn: () => api<{ presets: Preset[] }>("/rule-presets") }).data?.presets ?? [];
  // กฎกลางอาจห้ามบางแบบ จึงเลือกแบบแรกที่ใช้ได้แทน
  const preset = (presets.find((p) => p.id === chosen && !p.forbidden) ?? presets.find((p) => !p.forbidden))?.id;
  async function run(fn: () => Promise<string>) {
    setBusy(true);
    try { const to = await fn(); await qc.invalidateQueries(); router.push(to); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="grid max-w-sm gap-8">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); const name = new FormData(e.currentTarget).get("name"); void run(async () => `/settings/${(await post<{ id: string }>("/projects", { name, preset })).id}/machine`); }}>
        <Field name="name" label={t("ชื่อโปรเจกต์", "Project name")} maxLength={80} />
        {presets.length > 0 && <fieldset className="mt-2"><legend className="mb-1 font-medium">{t("ทีมนี้อนุมัติกันแบบไหน", "How does this team approve")}</legend>
          <div className="border-t">{presets.map((p) => <label key={p.id} className={`flex min-h-11 items-start gap-3 border-b py-2.5 ${p.forbidden ? "text-muted-foreground" : "cursor-pointer"}`}>
            <input type="radio" name="preset" className="mt-1 size-5 shrink-0 accent-foreground" checked={preset === p.id} disabled={p.forbidden} onChange={() => setChosen(p.id)} />
            <span><span className="font-medium">{p.name}</span>{p.recommended && ` (${t("แนะนำ", "recommended")})`}<span className="block text-[15px] text-muted-foreground">{p.description}{p.forbidden && `. ${t("กฎกลางไม่ให้ใช้", "Not allowed by the organisation rules")}`}</span></span></label>)}</div>
          <p className="mt-1 text-[15px] text-muted-foreground">{t("แก้รายขั้นทีหลังได้", "You can change each stage later")}</p></fieldset>}
        <BigButton type="submit" disabled={busy}>{t("เพิ่ม แล้วไปเพิ่มเครื่อง", "Add, then connect a machine")}</BigButton>
      </form>
      <div>
        <p className="text-muted-foreground">{t("อยากดูหน้าจอก่อน ใช้งานสมมติ 3 งาน ไม่มี agent มารับ", "Want to look around first? Use 3 made-up pieces of work with no agent")}</p>
        <BigButton variant="outline" className="mt-2" disabled={busy} onClick={() => run(async () => { await post("/projects/demo"); return "/"; })}>{t("เพิ่มโปรเจกต์ตัวอย่าง", "Add sample project")}</BigButton>
      </div>
    </div>
  );
}
