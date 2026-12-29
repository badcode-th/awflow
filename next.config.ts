import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ใช้ตอนสร้าง Docker image
  output: process.env.AWFLOW_STANDALONE ? "standalone" : undefined,
  // PGlite โหลดไฟล์ของตัวเองผ่าน URL ถ้าถูกรวมเข้า bundle หน้าเว็บจะเปิดฐานข้อมูลไม่ได้
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  headers: async () => [{ source: "/:path*", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "same-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ] }],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
