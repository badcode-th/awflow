import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ใช้ตอนสร้าง Docker image
  output: process.env.AWFLOW_STANDALONE ? "standalone" : undefined,
  // PGlite โหลดไฟล์ของตัวเองผ่าน URL ถ้าถูกรวมเข้า bundle หน้าเว็บจะเปิดฐานข้อมูลไม่ได้
  serverExternalPackages: ["@electric-sql/pglite"],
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
