import { chmodSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { resumeWithMessage } from "../packages/connector/src/agent";
import type { DeliveryJob, DeliveryReport } from "../packages/connector/src/protocol";
import { Runner } from "../packages/connector/src/runner";
import { redact, snapshot } from "../packages/connector/src/snapshot";
import { blocks } from "../src/components/markdown";
import { toCsv } from "../src/lib/csv";

const demo = path.join(import.meta.dirname, "../packages/reader/demo/workspace");
const tmp = () => mkdtempSync(path.join(tmpdir(), "awflow-test-"));

test("ตัดรหัสลับออกก่อนส่งขึ้นเว็บ", () => {
  const s = redact("password: hunter2hunter2\nglpat-abcdefghijklmnop1234\npostgres://u:s3cretpw@db/x\nBearer abcdefghijklmnopqrstuv");
  for (const x of ["hunter2", "glpat-", "s3cretpw", "abcdefghijklmnopqrstuv"]) expect(s).not.toContain(x);
});
test("ไม่ส่งไฟล์ภายในของ AI-DLC และ memory.md", async () => {
  const { works } = await snapshot(demo);
  expect(works.length).toBeGreaterThan(0);
  const paths = works.flatMap((w) => w.docs.map((d) => d.path));
  expect(paths.filter((p) => /memory\.md$|\.aidlc-|\/audit/.test(p))).toEqual([]);
});
test("ไม่ส่ง Approve ถ้า gate บนเครื่องไม่ตรงกับที่คนอนุมัติ", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const job: DeliveryJob = { id: "j", kind: "approve", space: "default", dir: "261115-offline-sync", stage: "user-stories", gateKey: "x", digest: "x", message: "Approve" };
  const reports: DeliveryReport[] = [], send = vi.fn();
  const r = new Runner({ root: dir, sync: async () => ({ project: "p", jobs: [job] }), report: async (_i, x) => { reports.push(x); }, busy: async () => false, send, log: () => {} });
  await r.tick(); await r.idle();
  expect(reports[0].status).toBe("stale");
  expect(send).not.toHaveBeenCalled();
});
test("ส่งข้อความทาง stdin และไม่ปิดการตรวจว่ามีคนจริง", async () => {
  const dir = tmp(), bin = path.join(dir, "fake");
  writeFileSync(bin, `#!/bin/sh\ncat > "${dir}/in"\nenv > "${dir}/env"\necho '{"is_error":false,"result":"ok"}'\n`); chmodSync(bin, 0o755);
  vi.stubEnv("AIDLC_SKIP_HUMAN_PRESENCE_GUARD", "1");
  const msg = "--help $(touch x) `id`";
  expect(await resumeWithMessage(dir, "s", msg, { command: bin, args: [], timeoutMs: 5000 })).toEqual({ ok: true, text: "ok" });
  expect(readFileSync(path.join(dir, "in"), "utf8")).toBe(msg);
  expect(readFileSync(path.join(dir, "env"), "utf8")).not.toContain("AIDLC_SKIP");
});
test("CSV ไม่ให้ Excel รันสูตร และแบ่งย่อหน้าไม่ตัดบล็อกโค้ด", () => {
  expect(toCsv(["a"], [["=1+1"], ['x"y']])).toBe('\uFEFF"a"\r\n"\'=1+1"\r\n"x""y"');
  expect(blocks("a\n\n```\nx\n\ny\n```\n\nb")).toEqual(["a", "```\nx\n\ny\n```", "b"]);
});
