import { requireUser } from "@/server/auth";
import { handle } from "@/server/http";
import { stagesFor } from "@/server/stages";

/** ขั้นที่ทีมเพิ่มเอง นอกจากขั้นมาตรฐานของ AI-DLC */
export const GET = handle(async () => stagesFor(await requireUser()));
