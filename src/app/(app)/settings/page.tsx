"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { DemoTag, Empty, Head, Line, PageHead, Panel, Two } from "@/components/bits";
import { useMe } from "@/components/first-run";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { ProjectItem, StatusView } from "@/lib/types";

/** ตั้งค่า: ทางเข้าเดียวของงานผู้ดูแล */
export default function Page() {
  const me = useMe();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => api<ProjectItem[]>("/projects") });
  const status = useQuery({ queryKey: ["status"], queryFn: () => api<StatusView>("/status") });
  const look = !!(me.data?.isAdmin || me.data?.isAuditor), mine = (projects.data ?? []).filter((p) => p.isAdmin || me.data?.isAuditor), mail = status.data?.mail;
  const org = [
    ...(look ? [["/people", t("บัญชีผู้ใช้", "Accounts"), t("สร้าง ปิด และดูบัญชี", "Create, disable and view accounts")], ["/org", t("กฎกลาง", "Organisation rules"), t("ความปลอดภัยและกฎที่ใช้กับทุกโปรเจกต์", "Security and rules for every project")]] : []),
    ...(look ? [["/audit", t("บันทึกตรวจสอบ", "Audit log"), t("ใครทำอะไรเมื่อไร", "Who did what, and when")]] : []),
  ];
  const item = (href: string, title: React.ReactNode, sub: string) => <Line key={href} main={<Two top={<Link href={href} className="underline decoration-zinc-300 underline-offset-4">{title}</Link>} sub={sub} />} />;
  return (
    <>
      <PageHead title={t("ตั้งค่า", "Settings")} />
      {me.data && projects.data && !mine.length && !org.length && <Empty title={t("ไม่มีส่วนที่คุณตั้งค่าได้", "There is nothing here you can change")} />}
      {mine.length > 0 && <Panel><Head title={t("โปรเจกต์", "Projects")} />{mine.map((p) => item(`/settings/${p.id}`, <>{p.name} {p.demo && <DemoTag />}</>, t("คน เครื่อง และกฎการอนุมัติ", "People, machines and approval rules")))}</Panel>}
      {org.length > 0 && <Panel><Head title={t("ทั้งองค์กร", "Organisation")} />{org.map(([href, title, sub]) => item(href, title, sub))}
        {mail?.lastError && <p className="mt-2 text-bad">{t(`ส่งอีเมลไม่สำเร็จ: ${mail.lastError}`, `Email sending failed: ${mail.lastError}`)}</p>}</Panel>}
    </>
  );
}
