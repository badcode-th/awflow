import "server-only";
import { cookies, headers } from "next/headers";
import { LANG_COOKIE, pickLang } from "@/lib/i18n";
import { currentUser, type User } from "./auth";
import { HttpError } from "./http";

/** หน้าเว็บโยน error จากการจำกัดเครือข่ายไม่ได้ ไม่อย่างนั้นจะเห็นหน้าพังแทนคำอธิบาย */
export async function pageUser(): Promise<User | null | "blocked"> {
  try { return await currentUser(); } catch (e) {
    if (e instanceof HttpError && e.code === "network") return "blocked";
    throw e;
  }
}
export async function Blocked() {
  const th = pickLang((await cookies()).get(LANG_COOKIE)?.value, process.env.AWFLOW_LANG, (await headers()).get("accept-language")) === "th";
  return <main className="mx-auto grid max-w-md gap-2 px-5 pt-[20vh]"><h1 className="text-2xl font-semibold">{th ? "เข้าจากเครือข่ายนี้ไม่ได้" : "You cannot use awflow from this network"}</h1><p>{th ? "ต่อเครือข่ายขององค์กรแล้วลองใหม่ หรือติดต่อผู้ดูแลระบบ" : "Connect to your organisation's network and try again, or ask an administrator"}</p></main>;
}
