import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import type { StageInfo } from "./stages";

const NONE: StageInfo[] = [];
/** ขั้นที่ทีมเพิ่มเองในโปรเจกต์ที่คนนี้เห็น โหลดไม่ได้ก็ยังใช้ขั้นมาตรฐานได้ */
export const useStages = () => useQuery({ queryKey: ["stages"], queryFn: () => api<StageInfo[]>("/stages") }).data ?? NONE;
