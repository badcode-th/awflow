import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, vi } from "vitest";
import { resumeWithMessage } from "../packages/connector/src/agent";
import type { DeliveryJob, DeliveryReport } from "../packages/connector/src/protocol";
import { Runner } from "../packages/connector/src/runner";
import { parseQuestions, redact, snapshot, type TurnStore } from "../packages/connector/src/snapshot";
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
  expect(await resumeWithMessage(dir, "s", msg, { command: bin, args: [], timeoutMs: 20_000 })).toEqual({ ok: true, text: "ok" });
  expect(readFileSync(path.join(dir, "in"), "utf8")).toBe(msg);
  expect(readFileSync(path.join(dir, "env"), "utf8")).not.toContain("AIDLC_SKIP");
});
test("CSV ไม่ให้ Excel รันสูตร และแบ่งย่อหน้าไม่ตัดบล็อกโค้ด", () => {
  expect(toCsv(["a"], [["=1+1"], ['x"y']])).toBe('\uFEFF"a"\r\n"\'=1+1"\r\n"x""y"');
  expect(blocks("a\n\n```\nx\n\ny\n```\n\nb")).toEqual(["a", "```\nx\n\ny\n```", "b"]);
});

test("อ่านคำถามจากไฟล์โดยข้าม Sources และ X และรู้จัก multi-select", () => {
  const items = parseQuestions(readFileSync(path.join(import.meta.dirname, "fixtures/stage-questions.md"), "utf8"));
  expect(items.map((x) => x.key)).toEqual(["Q1", "Q2"]);
  expect(items[0]).toMatchObject({ title: "[Product] How should extra arguments be handled?", multi: false });
  expect(items[0].options.map((x) => x.label)).toEqual(["Use only the first argument as the name; ignore the rest", "Join every argument into one name"]);
  expect(items[1].options).toHaveLength(2);
  expect(parseQuestions(readFileSync(path.join(import.meta.dirname, "fixtures/summary-questions.md"), "utf8"))[0].multi).toBe(true);
});

test("คำถามใช้บริบทจาก transcript หลักเท่านั้นและปิดบังรหัสลับ", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const record = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync");
  const q = "aidlc/spaces/default/intents/261115-offline-sync/inception/user-stories/synthetic-questions.md";
  mkdirSync(path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync/inception/user-stories"), { recursive: true });
  writeFileSync(path.join(dir, q), readFileSync(path.join(import.meta.dirname, "fixtures/stage-questions.md")));
  const audit = path.join(record, "audit", "demo-host-e2a42eddddfa.md");
  writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n## Decision Recorded\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: DECISION_RECORDED\n**Stage**: user-stories\n**Decision**: Choose the behavior\n**Options**: A. Keep it,B. Change it\n**Question Id**: synthetic-q1\n**Question Type**: stage-question\n**Questions File**: ${q}\n**Question Chat**: synthetic-session\n`);
  const claude = path.join(dir, "claude");
  mkdirSync(path.join(claude, "projects/p"), { recursive: true });
  writeFileSync(path.join(claude, "projects/p/synthetic-session.jsonl"), [
    JSON.stringify({ type: "assistant", timestamp: "2098-12-31T23:59:00Z", message: { role: "assistant", content: [{ type: "text", text: "old text" }] } }),
    JSON.stringify({ type: "assistant", timestamp: "2099-01-01T00:00:01Z", isSidechain: true, message: { role: "assistant", content: [{ type: "text", text: "glpat-sidechainsecret123456" }] } }),
    JSON.stringify({ type: "assistant", timestamp: "2099-01-01T00:00:02Z", message: { role: "assistant", content: [{ type: "text", text: "Current answer password: secret123456" }] } }),
  ].join("\n"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", claude);
  try {
    const work = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!;
    expect(work.questions.some((x) => x.context === "Current answer password: [ปิดบัง]")).toBe(true);
    expect(work.questions.some((x) => x.context?.includes("old text") || x.context?.includes("glpat-sidechain"))).toBe(false);
  } finally { vi.unstubAllEnvs(); }
});

test("chat question เกิดจาก turn ที่ connector รันและหายเมื่อมี human turn ใหม่", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const session = "11111111-1111-4111-8111-111111111111";
  mkdirSync(path.join(dir, "aidlc/.aidlc-engine/sessions"), { recursive: true });
  writeFileSync(path.join(dir, "aidlc/.aidlc-engine/sessions", `${session}.binding.json`), JSON.stringify({ space: "default", intent: "261115-offline-sync", boundAt: "2099-01-01T00:00:00Z" }));
  const claude = path.join(dir, "claude"); mkdirSync(path.join(claude, "projects/p"), { recursive: true });
  vi.stubEnv("CLAUDE_CONFIG_DIR", claude);
  const turns: TurnStore = { load: async () => ({ session, endedAt: Date.parse("2099-01-01T00:00:00Z"), reply: "เสร็จแล้ว" }), save: async () => {} };
  try {
    expect((await snapshot(dir, { turns })).works.find((x) => x.dir === "261115-offline-sync")?.questions.at(-1)).toMatchObject({ type: "chat", key: `chat:${session}:${Date.parse("2099-01-01T00:00:00Z")}` });
    writeFileSync(path.join(dir, "aidlc/.aidlc-engine/sessions", `${session}.binding.json`), JSON.stringify({ space: "default", intent: "261115-markdown-export", boundAt: "2099-01-01T00:00:00Z" }));
    expect((await snapshot(dir, { turns })).works.find((x) => x.dir === "261115-markdown-export")?.questions).toEqual([]);
    writeFileSync(path.join(dir, "aidlc/.aidlc-engine/sessions", `${session}.binding.json`), JSON.stringify({ space: "default", intent: "261115-offline-sync", boundAt: "2099-01-01T00:00:00Z" }));
    writeFileSync(path.join(claude, "projects/p", `${session}.jsonl`), JSON.stringify({ type: "user", timestamp: "2099-01-01T00:01:00Z", message: { role: "user", content: [{ type: "text", text: "ต่อเลย" }] } }));
    expect((await snapshot(dir, { turns })).works.find((x) => x.dir === "261115-offline-sync")?.questions.some((x) => x.type === "chat")).toBe(false);
  } finally { vi.unstubAllEnvs(); }
});

test("สร้าง plan/unit gate จาก checkpoint และเปลี่ยน digest เมื่อ proof เปลี่ยน", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const record = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync");
  const docDir = path.join(record, "construction/code-generation/unit-a"); mkdirSync(docDir, { recursive: true });
  writeFileSync(path.join(docDir, "code-generation-plan.md"), "# plan\n");
  writeFileSync(path.join(docDir, "unit-test-instructions.md"), "# tests\n");
  const audit = path.join(record, "audit", "demo-host-e2a42eddddfa.md");
  const append = (row: string) => writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n${row}`);
  append("## Plan\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: GATE_REJECTED\n**Stage**: code-generation\n**Checkpoint**: Code Generation Plan Approval\n**Unit**: unit-a\n");
  append("## Plan\n**Timestamp**: 2099-01-01T00:00:01Z\n**Event**: DECISION_RECORDED\n**Stage**: code-generation\n**Checkpoint**: Code Generation Plan Approval\n**Unit**: unit-a\n**Question Id**: plan-q\n**Question Type**: plan-approval\n**Question Chat**: plan-session\n");
  append("## Unit\n**Timestamp**: 2099-01-01T00:00:02Z\n**Event**: DECISION_RECORDED\n**Stage**: code-generation\n**Checkpoint**: Construction Unit Approval\n**Unit**: unit-a\n**Question Id**: unit-q\n**Question Type**: unit-checkpoint\n**Fingerprint**: fp-1\n**Verification Command SHA-256**: cmd-1\n");
  const first = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!;
  expect(first.gates.find((x) => x.kind === "plan")).toMatchObject({ key: "q:plan-q", unit: "unit-a", round: 2 });
  const unit = first.gates.find((x) => x.kind === "unit")!;
  expect(unit.docs.map((x) => x.name)).toEqual(["code-generation-plan.md", "unit-test-instructions.md"]);
  append("## Verification\n**Timestamp**: 2099-01-01T00:00:03Z\n**Event**: CHECKPOINT_VERIFICATION_RECORDED\n**Stage**: code-generation\n**Unit**: unit-a\n**Fingerprint**: fp-2\n**Verified**: true\n");
  const second = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!;
  expect(second.gates.find((x) => x.kind === "unit")?.digest).not.toBe(unit.digest);
});

test("answer delivery ตรวจ digest, ใช้แชตของคำถาม และไม่ส่ง job เดิมซ้ำ", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const record = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync");
  const q = "aidlc/spaces/default/intents/261115-offline-sync/inception/user-stories/synthetic-questions.md";
  mkdirSync(path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync/inception/user-stories"), { recursive: true });
  writeFileSync(path.join(dir, q), readFileSync(path.join(import.meta.dirname, "fixtures/stage-questions.md")));
  const audit = path.join(record, "audit", "demo-host-e2a42eddddfa.md");
  writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n## Question\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: DECISION_RECORDED\n**Stage**: user-stories\n**Decision**: Choose the behavior\n**Question Id**: answer-q\n**Question Type**: stage-question\n**Questions File**: ${q}\n**Question Chat**: answer-session\n`);
  const before = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!;
  const answer = before.questions.find((x) => x.key === "q:answer-q")!;
  const staleReports: DeliveryReport[] = [];
  const staleJob: DeliveryJob = { id: "stale-job", kind: "answer", space: "default", dir: "261115-offline-sync", stage: "user-stories", gateKey: "q:answer-q", digest: "old", message: "Q1: A" };
  const stale = new Runner({ root: dir, turns: { load: async () => null, save: async () => {} }, sync: async () => ({ project: "p", jobs: [staleJob] }), report: async (_id, report) => { staleReports.push(report); }, busy: async () => false, send: vi.fn(), log: () => {} });
  await stale.tick(); await stale.idle();
  expect(staleReports).toContainEqual({ status: "stale", error: "คำถามเปลี่ยนไปแล้ว" });
  const reports: DeliveryReport[] = [], send = vi.fn(async () => ({ ok: true, text: "done" }));
  const job: DeliveryJob = { id: "answer-job", kind: "answer", space: "default", dir: "261115-offline-sync", stage: "user-stories", gateKey: "q:answer-q", digest: answer.digest, message: "Q1: A" };
  const turns: TurnStore = { load: async () => null, save: async () => {} };
  const r = new Runner({ root: dir, turns, sync: async () => ({ project: "p", jobs: [job] }), report: async (_id, report) => { reports.push(report); }, busy: async () => false, send, log: () => {} });
  await r.tick(); await r.idle(); await r.tick(); await r.idle();
  expect(send).toHaveBeenCalledTimes(1);
  expect(reports).toContainEqual({ status: "sent" });
  expect(reports).toContainEqual({ status: "finished" });
});

test("คำถามชุดเดียวเป็นหนึ่งรายการ และปิดเมื่อไฟล์ตอบครบ", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const record = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync"), folder = path.join(record, "inception/user-stories");
  mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "user-stories-questions.md"), text = readFileSync(path.join(import.meta.dirname, "fixtures/stage-questions.md"), "utf8");
  const audit = path.join(record, "audit", "demo-host-e2a42eddddfa.md");
  const add = (row: string) => writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n${row}`);
  const read = async () => (await snapshot(dir, { turns: { load: async () => null, save: async () => {} } })).works.find((x) => x.dir === "261115-offline-sync")!;
  writeFileSync(file, text);
  add("## Decision Recorded\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: DECISION_RECORDED\n**Stage**: user-stories\n**Decision**: Q1; Q2\n**Options**: A,B,X. Other\n**Question Id**: set-1\n**Question Type**: stage-question\n");
  const open = (await read()).questions.filter((x) => x.key === "q:set-1");
  expect(open).toHaveLength(1);
  expect(open[0].items.map((x) => x.key)).toEqual(["Q1", "Q2"]);
  writeFileSync(file, text.replace(/^\[Answer\]:.*$/gm, "[Answer]: A"));
  add("## Question Answered\n**Timestamp**: 2099-01-01T00:01:00Z\n**Event**: QUESTION_ANSWERED\n**Stage**: user-stories\n**Details**: Q1: A; Q2: A\n");
  add("## Decision Recorded\n**Timestamp**: 2099-01-01T00:02:00Z\n**Event**: DECISION_RECORDED\n**Stage**: user-stories\n**Decision**: Does this look correct?\n**Options**: |Looks correct, all of it|Request changes\n**Question Id**: sum-1\n**Question Type**: summary-confirmation\n");
  const later = await read();
  expect(later.questions.map((x) => x.key)).toEqual(["q:sum-1"]);
  expect(later.questions[0].items[0].options.map((x) => x.value)).toEqual(["Looks correct, all of it", "Request changes"]);
  expect(later.closed).toContainEqual({ key: "q:set-1", outcome: "answered", at: "2099-01-01T00:01:00Z" });
});

test("คำถามจาก engine มีตัวเลือกเป็น JSON", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const audit = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync/audit/demo-host-e2a42eddddfa.md");
  writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n## Question Asked\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: QUESTION_ASKED\n**Question Id**: eng-1\n**Question Type**: guard-recovery\n**Stage**: user-stories\n**Options**: ["Stop, and wait","Go on"]\n`);
  const q = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!.questions.find((x) => x.key === "q:eng-1")!;
  expect(q.items).toEqual([{ key: "answer", title: "agent รอคำตอบ", body: "", multi: false, options: [{ value: "Stop, and wait", label: "Stop, and wait" }, { value: "Go on", label: "Go on" }] }]);
});
