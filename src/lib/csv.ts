/** นำหน้าด้วย ' เมื่อค่าขึ้นต้นแบบสูตร ไม่ให้ Excel รันข้อความที่คนพิมพ์มา */
const cell = (v: unknown) => { const s = String(v); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };
export const toCsv = (head: string[], rows: unknown[][]) => "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
