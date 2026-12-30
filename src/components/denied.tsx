"use client";
import { Empty } from "@/components/bits";
import { t } from "@/lib/i18n";

export function Denied() {
  return <Empty title={t("คุณไม่มีสิทธิ์ดูหน้านี้", "You do not have access to this page")}>{t("ถ้าต้องใช้ ขอให้ผู้ดูแลระบบเพิ่มสิทธิ์", "Ask a system admin if you need it")}</Empty>;
}
