import type { Metadata } from "next";
import { IBM_Plex_Sans_Thai } from "next/font/google";
import { cookies, headers } from "next/headers";
import { Providers } from "@/components/providers";
import { LANG_COOKIE, pickLang } from "@/lib/i18n";
import "./globals.css";

const plex = IBM_Plex_Sans_Thai({ variable: "--font-plex-thai", subsets: ["thai", "latin"], weight: ["400", "500", "600"] });
const requestLang = async () => pickLang((await cookies()).get(LANG_COOKIE)?.value, process.env.AWFLOW_LANG, (await headers()).get("accept-language"));

export async function generateMetadata(): Promise<Metadata> {
  const th = (await requestLang()) === "th";
  return { title: { default: "awflow", template: "%s | awflow" }, description: th ? "ดูงาน AI-DLC ของทีม อ่านเอกสาร และอนุมัติให้ agent ทำต่อ" : "See your team's AI-DLC work, read documents and approve the next step" };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={await requestLang()} className={`${plex.variable} antialiased`}>
      <body className="min-h-dvh"><Providers>{children}</Providers></body>
    </html>
  );
}
