/** ผลตรวจของ agent ผู้ตรวจ ตามรูปแบบไฟล์ reviews/review-NN.md ของ AI-DLC */
export interface Finding { id: string; severity: string; where: string; text: string; action: string; open: boolean }
export interface Review { ready: boolean; findings: Finding[] }

/** ตัดช่องตารางโดยไม่ตัดที่ \\| */
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((x) => x.trim().replace(/\\\|/g, "|"));

export function parseReview(text: string): Review | null {
  const verdict = /^\*\*Verdict:\*\*\s*(READY|NOT-READY)\s*$/m.exec(text)?.[1];
  if (!verdict) return null;
  const lines = text.split("\n"), at = lines.findIndex((l) => /^\|\s*ID\s*\|/i.test(l));
  const findings: Finding[] = [];
  if (at >= 0) {
    const head = cells(lines[at]).map((x) => x.toLowerCase()), col = (row: string[], name: string) => row[head.indexOf(name)] ?? "";
    for (const line of lines.slice(at + 2)) {
      if (!line.trim().startsWith("|")) break;
      const row = cells(line), id = col(row, "id");
      if (!id || id === "-") continue;
      const status = col(row, "status");
      findings.push({ id, severity: col(row, "severity"), where: col(row, "location").replace(/^aidlc\/spaces\/[^/]+\/intents\/[^/]+\//, ""), text: col(row, "finding"), action: col(row, "required action"), open: !/^(resolved|fixed|closed|withdrawn)/i.test(status) });
    }
  }
  return { ready: verdict === "READY", findings };
}

/** ไฟล์ผลตรวจล่าสุดในชุดเอกสารของขั้นนี้ */
export function latestReview<T extends { path: string; text: string }>(docs: T[]) {
  const doc = docs.filter((d) => /\/reviews\/review-\d+\.md$/.test(d.path)).toSorted((a, b) => a.path.localeCompare(b.path, "en", { numeric: true })).at(-1);
  return doc ? parseReview(doc.text) : null;
}
