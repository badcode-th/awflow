"use client";
import { Empty, PageHead } from "@/components/bits";
import { AddProject, useMe } from "@/components/first-run";
import { t } from "@/lib/i18n";
export default function Page() {
  const me = useMe().data;
  if (me && !me.isAdmin) return <Empty title={t("เฉพาะผู้ดูแลระบบเพิ่มโปรเจกต์ได้", "Only a system admin can add a project")} />;
  return <><PageHead title={t("เพิ่มโปรเจกต์", "Add project")} back={{ href: "/projects", label: t("โปรเจกต์", "Project") }} /><AddProject /></>;
}
