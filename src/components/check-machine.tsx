"use client";
import { useState } from "react";
import { TextButton } from "@/components/bits";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import type { ProjectAdmin } from "@/lib/types";

const TRIES = 10, EVERY_MS = 2_000;

/** รอเครื่องรายงานรอบใหม่ ยืนยันได้แค่ว่าตัวเชื่อมติดต่อเว็บอยู่ ไม่ได้ส่งอะไรเข้าแชต */
export function CheckMachine({ projectId, machineId }: { projectId: string; machineId: string }) {
  const [state, setState] = useState<"idle" | "checking" | "ok" | "silent" | "error">("idle");
  async function check() {
    setState("checking");
    try {
      const seen = async () => (await api<ProjectAdmin>(`/projects/${projectId}`)).machines.find((m) => m.id === machineId)?.lastSeenAt ?? null;
      const before = await seen();
      for (let i = 0; i < TRIES; i++) {
        await new Promise((done) => setTimeout(done, EVERY_MS));
        const now = await seen();
        if (now && now !== before) return setState("ok");
      }
      setState("silent");
    } catch { setState("error"); }
  }
  return (
    <span className="grid justify-items-start">
      <TextButton disabled={state === "checking"} onClick={check}>{state === "checking" ? t("กำลังรอเครื่อง", "Waiting for the machine") : t("ตรวจการเชื่อมต่อ", "Check connection")}</TextButton>
      <span role="status" className={`text-sm ${state === "ok" ? "text-ok" : "text-bad"}`}>
        {state === "ok" ? t("เครื่องตอบแล้ว ตัวเชื่อมทำงานอยู่", "The machine reported. The connector is running")
          : state === "silent" ? t("ไม่มีรายงานใน 20 วินาที เปิดเครื่อง แล้วบอก agent ให้เปิดตัวเชื่อม", "Nothing in 20 seconds. Wake the machine and ask the agent to start the connector")
          : state === "error" ? t("ตรวจไม่ได้ ลองใหม่", "Could not check. Try again") : ""}
      </span>
    </span>
  );
}
