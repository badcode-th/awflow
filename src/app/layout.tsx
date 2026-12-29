import type { Metadata } from "next";
import type { ReactNode } from "react";
import { IBM_Plex_Sans_Thai } from "next/font/google";
import { Providers } from "@/components/providers";
import "./globals.css";

const plex = IBM_Plex_Sans_Thai({ variable: "--font-plex-thai", subsets: ["thai", "latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: { default: "awflow", template: "%s | awflow" },
  description: "ดูงาน AI-DLC ของทีม อ่านเอกสาร และอนุมัติให้ agent ทำต่อ",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="th" className={`${plex.variable} antialiased`}>
      <body className="min-h-dvh"><Providers>{children}</Providers></body>
    </html>
  );
}
