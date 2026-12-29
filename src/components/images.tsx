"use client";
import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { fileUrl } from "@/lib/files";
import { t } from "@/lib/i18n";

/** ภาพของขั้นนี้ เช่น mockup กดเพื่อดูขนาดใหญ่ */
export function Images({ project, images }: { project: string; images: { path: string; name: string }[] }) {
  const [open, setOpen] = useState<string | null>(null), big = images.find((x) => x.path === open);
  if (!images.length) return null;
  return (
    <section className="mb-8"><h2 className="mb-2 font-semibold">{t("ภาพ", "Images")}</h2>
      <ul className="grid gap-4 sm:grid-cols-2">{images.map((x) => <li key={x.path}><button type="button" onClick={() => setOpen(x.path)} className="block w-full text-left">
        {/* eslint-disable-next-line @next/next/no-img-element -- ไฟล์ต้องล็อกอินก่อน ตัวย่อรูปของ Next ดึงให้ไม่ได้ */}
        <img src={fileUrl(project, x.path)} alt="" loading="lazy" className="aspect-video w-full border object-contain" /><span className="mt-1 block text-[15px] wrap-anywhere underline underline-offset-3">{x.name}</span></button></li>)}</ul>
      <Dialog open={!!big} onOpenChange={(o) => !o && setOpen(null)}><DialogContent className="max-h-[95dvh] overflow-auto sm:max-w-[min(95vw,1200px)]">
        {big && <><DialogTitle className="pr-8 wrap-anywhere">{big.name}</DialogTitle>
          {/* eslint-disable-next-line @next/next/no-img-element -- เหตุผลเดียวกับด้านบน */}
          <img src={fileUrl(project, big.path)} alt={big.name} className="mx-auto h-auto max-w-full" /></>}
      </DialogContent></Dialog></section>
  );
}
