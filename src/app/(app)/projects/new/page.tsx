import { PageHead } from "@/components/bits";
import { AddProject } from "@/components/first-run";
export default function Page() {
  return <><PageHead title="เพิ่มโปรเจกต์" back={{ href: "/projects", label: "โปรเจกต์" }} /><AddProject /></>;
}
