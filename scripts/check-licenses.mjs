// ตรวจว่าแพ็กเกจที่ไปกับเว็บใช้สัญญาอนุญาตที่นำไปแจกต่อได้ อ่านจาก package-lock.json ไม่ต้องใช้เน็ต
import { readFileSync } from "node:fs";
const OK = new Set(["MIT", "MIT-0", "ISC", "BSD-2-Clause", "BSD-3-Clause", "0BSD", "Apache-2.0", "CC0-1.0", "CC-BY-4.0", "Unlicense", "BlueOak-1.0.0", "Python-2.0", "PostgreSQL"]);
// ไลบรารีภาพที่ Next.js เลือกใช้ โหลดแยกและไม่ได้แก้
const REVIEWED = [/^@img\/sharp-/];
const fits = (l) => l.replace(/[()]/g, "").split(/\s+OR\s+/).some((x) => x.split(/\s+AND\s+/).every((y) => OK.has(y.trim())));
const bad = [];
for (const [where, p] of Object.entries(JSON.parse(readFileSync("package-lock.json", "utf8")).packages)) {
  if (!where.includes("node_modules/") || p.dev || p.link) continue;
  const name = where.split("node_modules/").at(-1), license = typeof p.license === "string" ? p.license : "UNKNOWN";
  if (!fits(license) && !REVIEWED.some((r) => r.test(name))) bad.push(`${name}@${p.version}: ${license}`);
}
console.log(bad.length ? `Check these licences:\n${bad.join("\n")}` : "All licences are fine");
process.exitCode = bad.length ? 1 : 0;
