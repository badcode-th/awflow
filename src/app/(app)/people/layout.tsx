import { Denied } from "@/components/denied";
import { currentUser } from "@/server/auth";

/** ผู้ดูแลระบบและผู้ตรวจสอบเท่านั้น API กันการอ่านและเขียนอยู่อีกชั้น */
export default async function Layout({ children }: { children: React.ReactNode }) {
  const u = await currentUser();
  return u && !u.is_admin && !u.is_auditor ? <Denied /> : children;
}
