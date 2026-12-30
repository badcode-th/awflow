"use client";
import { useQuery } from "@tanstack/react-query";
import { LinkButton } from "@/components/bits";
import { useProject } from "@/components/shell";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { GateItem, QuestionItem } from "@/lib/types";
import { waitingItems } from "@/lib/waiting";

/** ไปเรื่องที่รอคุณนานสุดเลย ไม่ต้องกลับไปเลือกเอง */
export function NextItem({ current, className }: { current: string; className?: string }) {
  const gates = useQuery({ queryKey: ["inbox"], queryFn: () => api<GateItem[]>("/inbox") });
  const asked = useQuery({ queryKey: ["questions"], queryFn: () => api<QuestionItem[]>("/questions") });
  const { keep } = useProject();
  const next = waitingItems(keep(gates.data ?? []), keep(asked.data ?? [])).find((x) => x.mine && x.id !== current);
  return <LinkButton href={next?.href ?? "/"} variant="outline" className={className}>{next ? t("ไปเรื่องถัดไป", "Next item") : t("กลับงานของฉัน", "Back to my work")}</LinkButton>;
}
