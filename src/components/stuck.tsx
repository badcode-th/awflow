"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BigButton, Panel, Pill, Two } from "@/components/bits";
import { Paged } from "@/components/paged";
import { useProject } from "@/components/shell";
import { api, post } from "@/lib/api";
import { t } from "@/lib/i18n";
import { msg } from "@/lib/messages";
import { stageName } from "@/lib/stages";
import { gateLabel } from "@/lib/status";
import type { StatusView } from "@/lib/types";

/** กดแล้วแต่ agent ยังไม่ได้รับ ไม่มีก็ไม่แสดง */
export function Stuck() {
  const { keep } = useProject(), qc = useQueryClient();
  const q = useQuery({ queryKey: ["status"], queryFn: () => api<StatusView>("/status") });
  const retry = useMutation({ mutationFn: (id: string) => post(`/deliveries/${id}/retry`), onError: (e) => { toast.error(e.message); }, onSettled: () => qc.invalidateQueries() });
  const items = keep(q.data?.stuck ?? []);
  if (!items.length) return null;
  return (
    <Panel><h2 className="mb-1 text-lg font-semibold">{t("กดแล้วแต่ agent ยังไม่ได้รับ", "Decided, but the agent has not received it")}</h2>
      <Paged items={items}>{(rows) => rows.map((g) => <div key={g.id} className="flex flex-wrap items-center gap-4 border-b py-2">
        <div className="min-w-60 flex-1"><Two top={<Link href={`/gates/${g.id}`} className="underline decoration-zinc-300 underline-offset-4">{g.work}</Link>} sub={`${stageName(g.stage)}${g.delivery?.error ? `: ${msg(g.delivery.error)}` : ""}`} /></div><Pill {...gateLabel(g)} />
        {g.canRetry && g.delivery?.status === "failed" && <BigButton variant="outline" disabled={retry.isPending} onClick={() => retry.mutate(g.delivery!.id)}>{t("ส่งอีกครั้ง", "Send again")}</BigButton>}</div>)}</Paged>
    </Panel>
  );
}
