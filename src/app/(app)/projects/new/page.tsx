import { PageHead } from "@/components/bits";
import { AddProject } from "@/components/first-run";
import { t } from "@/lib/i18n";
export default function Page() {
  return <><PageHead title={t("เพิ่มโปรเจกต์", "Add project")} back={{ href: "/projects", label: t("โปรเจกต์", "Project") }} /><AddProject /></>;
}
