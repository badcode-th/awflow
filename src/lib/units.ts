import type { WorkDetail } from "./types";

type Unit = Pick<WorkDetail["units"][number], "name" | "dependsOn" | "stages">;
export const unitDone = (u: Pick<Unit, "stages">) => u.stages.length > 0 && u.stages.every((s) => s.state === "done");
export const unitStarted = (u: Pick<Unit, "stages">) => u.stages.some((s) => s.state !== "todo");
/** Unit ที่ต้องรอและยังไม่เสร็จ ชื่อที่ไม่พบในงานนี้ถือว่ายังไม่เสร็จ */
export const waitsFor = (u: Unit, all: readonly Unit[]) => u.dependsOn.filter((d) => { const x = all.find((y) => y.name === d); return !x || !unitDone(x); });
