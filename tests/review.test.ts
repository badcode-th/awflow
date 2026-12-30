import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { latestReviews, parseReview } from "@/lib/review";

const row = (id: string, status: string, text = "x") => `| ${id} | Minor | aidlc/spaces/default/intents/w/inception/a.md > H | ${text} | do it | ${status} |`;
const file = (verdict: string, rows: string[]) => `## Review\n\n**Verdict:** ${verdict}\n**Iteration:** 1\n\n### Findings\n\n| ID | Severity | Location | Finding | Required action | Status |\n|---|---|---|---|---|---|\n${rows.join("\n")}\n\n### Summary\n\nok`;

test("อ่านผลตรวจจากไฟล์ตัวอย่างของ AI-DLC", () => {
  const text = readFileSync("packages/reader/demo/workspace/aidlc/spaces/default/intents/261115-offline-sync/inception/requirements-analysis/reviews/review-02.md", "utf8");
  expect(parseReview(text)).toEqual({ ready: true, findings: [] });
});
test("นับเฉพาะข้อที่ยังไม่แก้ และใช้ไฟล์ล่าสุด", () => {
  const [r] = latestReviews([{ path: "s/reviews/review-10.md", text: file("NOT-READY", [row("R-1", "Resolved (reviewer)"), row("R-2", "New", "a \\| b")]) }, { path: "s/reviews/review-9.md", text: file("READY", []) }, { path: "s/a.md", text: "" }]);
  expect(r.ready).toBe(false);
  expect(r.findings.filter((f) => f.open)).toEqual([{ id: "R-2", severity: "Minor", where: "inception/a.md > H", text: "a | b", action: "do it", open: true }]);
  expect(parseReview("no verdict")).toBeNull();
});
test("ขั้นที่แยก Unit ใช้ผลตรวจล่าสุดของทุก Unit", () => {
  const at = (unit: string, n: string) => `aidlc/x/construction/${unit}/functional-design/reviews/review-${n}.md`;
  const r = latestReviews([{ path: at("u1", "01"), text: file("READY", []) }, { path: at("u1", "02"), text: file("NOT-READY", []) }, { path: at("u2", "01"), text: file("READY", []) }]);
  expect(r.map((x) => [x.unit, x.ready])).toEqual([["u1", false], ["u2", true]]);
});
