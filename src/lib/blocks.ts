/** แบ่งตามย่อหน้าโดยไม่ตัดกลางบล็อกโค้ด */
export function blocks(text: string) {
  const out: string[] = [];
  let cur: string[] = [], fence = false;
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (!line.trim() && !fence) { if (cur.length) out.push(cur.join("\n")); cur = []; } else cur.push(line);
  }
  if (cur.length) out.push(cur.join("\n"));
  return out;
}
