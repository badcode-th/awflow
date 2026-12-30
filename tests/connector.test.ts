import { join } from "node:path";
import { rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { intents, prepareBranch } from "../packages/connector/src/autofix";
import { behindUpstream } from "../packages/connector/src/git";
import { chmodSync, closeSync, cpSync, openSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { resumeWithMessage, sessionBusy } from "../packages/connector/src/agent";
import { chatOpen, findChat, said } from "../packages/connector/src/chats";
import type { DeliveryJob, DeliveryReport } from "../packages/connector/src/protocol";
import { Runner } from "../packages/connector/src/runner";
import { parseQuestions, redact, snapshot, type TurnStore } from "../packages/connector/src/snapshot";
import { blocks } from "../src/components/markdown";
import { toCsv } from "../src/lib/csv";

const demo = path.join(import.meta.dirname, "../packages/reader/demo/workspace");
afterEach(() => { vi.unstubAllEnvs(); });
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

test("คำถามที่ engine ข้ามไปแล้วไม่ค้างบนเว็บ และไม่อ้างว่าตอบแล้วถ้าไม่มีบันทึก", async () => {
  const setup = () => {
    const dir = tmp(); cpSync(demo, dir, { recursive: true });
    const record = path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync"), audit = path.join(record, "audit/demo-host-e2a42eddddfa.md");
    const append = (row: string) => writeFileSync(audit, `${readFileSync(audit, "utf8")}\n---\n\n${row}`);
    const ask = (type: string, at = "2099-01-01T00:00:00Z") => append(`## Question Asked\n**Timestamp**: ${at}\n**Event**: QUESTION_ASKED\n**Question Id**: ask-1\n**Question Type**: ${type}\n**Question Chat**: chat-1\n**State Digest**: s1\n**Stage**: user-stories\n**Options**: ["Just me","Several teams or people"]\n`);
    const turn = (s: number, open: string, chat = "chat-1") => append(`## Human Turn\n**Timestamp**: 2099-01-01T00:00:0${s}Z\n**Event**: HUMAN_TURN\n**Session**: ${chat}\n${open ? `**Open Questions**: ${open}\n` : ""}`);
    const look = async () => { const w = (await snapshot(dir)).works.find((x) => x.dir === "261115-offline-sync")!; return { open: w.questions.some((x) => x.key === "q:ask-1"), outcome: w.closed.find((x) => x.key === "q:ask-1")?.outcome }; };
    const marker = (m: object) => { mkdirSync(path.join(record, ".aidlc-engine"), { recursive: true }); writeFileSync(path.join(record, ".aidlc-engine/active-directive.json"), JSON.stringify(m)); };
    return { append, ask, turn, look, marker };
  };
  const a = setup(); a.ask("construction-staffing"); a.turn(1, "ask-1"); a.turn(2, "", "another-chat");
  expect(await a.look()).toEqual({ open: true, outcome: undefined });
  a.turn(3, "");
  expect(await a.look()).toEqual({ open: false, outcome: "closed" });

  const b = setup(); b.ask("construction-staffing"); b.turn(1, "ask-1");
  b.append("## Unit Ownership Set\n**Timestamp**: 2099-01-01T00:00:02Z\n**Event**: UNIT_OWNERSHIP_SET\n**Mode**: solo\n"); b.turn(3, "");
  expect(await b.look()).toEqual({ open: false, outcome: "answered" });

  const c = setup(); c.ask("project-type"); c.turn(1, "ask-1"); c.turn(2, "");
  expect(await c.look()).toEqual({ open: false, outcome: "answered" });

  const past = "2026-12-20T00:00:00Z";
  const e = setup(); e.ask("construction-staffing", past); e.marker({ version: 2, kind: "ask", ask_type: "construction-staffing" });
  expect((await e.look()).open).toBe(true);
  e.marker({ version: 2, kind: "run-stage" });
  expect(await e.look()).toEqual({ open: false, outcome: "closed" });
  const f = setup(); f.ask("construction-staffing"); f.marker({ version: 2, kind: "run-stage" });
  expect((await f.look()).open).toBe(true);
});

test("แชตของ Codex: หาเจอ อ่านบริบท และส่งข้อความด้วย codex exec resume", async () => {
  const home = tmp(), id = "01a2c40b-1be8-7773-9092-9e0bf58bc03b", day = path.join(home, "sessions/2026/12/30"), dir = tmp(), bin = path.join(dir, "fake");
  vi.stubEnv("CODEX_HOME", home); vi.stubEnv("CLAUDE_CONFIG_DIR", path.join(home, "none"));
  mkdirSync(day, { recursive: true });
  const row = (role: string, type: string, text: string, at: string) => JSON.stringify({ timestamp: at, type: "response_item", payload: { type: "message", role, content: [{ type, text }] } });
  writeFileSync(path.join(day, `rollout-2026-12-30T06-03-13-${id}.jsonl`), [row("user", "input_text", "<environment_context>x</environment_context>", "2026-12-30T01:00:00Z"), row("user", "input_text", "start", "2026-12-30T01:00:01Z"), row("assistant", "output_text", "Here is the plan", "2026-12-30T01:00:02Z"), "{half"].join("\n"));
  expect((await findChat(id))?.agent).toBe("codex");
  expect(await findChat("../../etc/passwd")).toBeNull();
  expect((await said(id)).map((x) => [x.role, x.text])).toEqual([["user", "start"], ["assistant", "Here is the plan"]]);
  expect(await sessionBusy(id)).toBe(true);
  expect(await sessionBusy(id, -1)).toBe(false);
  writeFileSync(bin, `#!/bin/sh\ncat > "${dir}/in"\necho "$@" > "${dir}/args"\necho progress >&2\necho done\n`); chmodSync(bin, 0o755);
  expect(await resumeWithMessage(dir, id, "Approve Plan", { agent: "codex", command: bin, args: ["--sandbox", "workspace-write"], timeoutMs: 20_000 })).toEqual({ ok: true, text: "done" });
  expect(readFileSync(path.join(dir, "in"), "utf8")).toBe("Approve Plan");
  expect(readFileSync(path.join(dir, "args"), "utf8").trim()).toBe(`exec --sandbox workspace-write resume ${id} -`);
  writeFileSync(bin, "#!/bin/sh\ncat >/dev/null\necho broken >&2\nexit 3\n");
  expect(await resumeWithMessage(dir, id, "x", { agent: "codex", command: bin, args: [], timeoutMs: 20_000 })).toEqual({ ok: false, text: "broken\n" });
});

test("แชตยังเปิดอยู่: บอกเว็บครั้งเดียวและไม่ส่ง จนกว่าจะปิดหรือสั่งให้ส่งเลย", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const { works } = await snapshot(dir);
  const work = works.find((w) => w.gates.length)!, gate = work.gates[0];
  let job: DeliveryJob = { id: "held-open", kind: "approve", space: work.space, dir: work.dir, stage: gate.stage, gateKey: gate.key, digest: gate.digest, message: "Approve" };
  const reports: DeliveryReport[] = [], send = vi.fn(async () => ({ ok: true, text: "done" })), notice = vi.fn();
  const r = new Runner({ root: dir, turns: { load: async () => null, save: async () => {} }, sync: async () => ({ project: "p", jobs: [job] }), report: async (_i, x) => { reports.push(x); }, busy: async () => false, open: async () => true, notice, send, log: () => {} });
  await r.tick(); await r.idle(); await r.tick(); await r.idle();
  expect(reports).toEqual([{ status: "waiting" }]);
  expect(notice).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  job = { ...job, force: true };
  await r.tick(); await r.idle();
  expect(send).toHaveBeenCalledTimes(1);
});
test("รู้ว่าแชตเปิดอยู่จากรายการของ Claude Code เฉพาะโปรเซสที่ยังอยู่", async () => {
  const dir = tmp(); mkdirSync(path.join(dir, "sessions"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", dir);
  const put = (name: string, o: object) => writeFileSync(path.join(dir, "sessions", name), JSON.stringify(o));
  put("1.json", { sessionId: "open", kind: "interactive", pid: process.pid });
  put("2.json", { sessionId: "gone", kind: "interactive", pid: 2 ** 22 + 12345 });
  expect([await chatOpen("open"), await chatOpen("gone"), await chatOpen("other")]).toEqual([true, false, false]);
});
test.skipIf(process.platform !== "darwin")("แชต Codex ถือว่าเปิดเมื่อมีโปรแกรมถือไฟล์แชตไว้", async () => {
  const home = tmp(), day = path.join(home, "sessions", "2026", "12", "30"), id = "01a2c785-ab10-7f51-84e0-35323fa423a1";
  mkdirSync(day, { recursive: true });
  const file = path.join(day, `rollout-2026-12-30T22-15-56-${id}.jsonl`);
  writeFileSync(file, "{}\n");
  vi.stubEnv("CODEX_HOME", home);
  expect(await chatOpen(id)).toBe(false);
  const fd = openSync(file, "a");
  try { expect(await chatOpen(id)).toBe(true); } finally { closeSync(fd); }
  expect(await chatOpen(id)).toBe(false);
});

test("บอกจำนวน commit ที่ตามหลัง remote โดยไม่แตะโฟลเดอร์งาน", async () => {
  const base = mkdtempSync(join(tmpdir(), "awflow-behind-"));
  const run = (dir: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: join(base, dir), encoding: "utf8" });
  run(".", "init", "-q", "--bare", "origin.git");
  run(".", "clone", "-q", "origin.git", "a");
  run("a", "commit", "-q", "--allow-empty", "-m", "1");
  run("a", "push", "-q", "origin", "HEAD");
  run(".", "clone", "-q", "origin.git", "b");
  expect(await behindUpstream(join(base, "b"))).toBe(0);
  run("a", "commit", "-q", "--allow-empty", "-m", "2");
  run("a", "push", "-q", "origin", "HEAD");
  const head = run("b", "rev-parse", "HEAD");
  expect(await behindUpstream(join(base, "b"))).toBe(1);
  expect(run("b", "rev-parse", "HEAD")).toBe(head);
  expect(await behindUpstream(base)).toBe(0);
  rmSync(base, { recursive: true, force: true });
});

test("เครื่องตามหลัง remote: ไม่ส่งจนกว่าจะ pull หรือสั่งให้ส่งเลย", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const { works } = await snapshot(dir);
  const work = works.find((w) => w.gates.length)!, gate = work.gates[0];
  const job: DeliveryJob = { id: "behind", kind: "approve", space: work.space, dir: work.dir, stage: gate.stage, gateKey: gate.key, digest: gate.digest, message: "Approve" };
  const reports: DeliveryReport[] = [], send = vi.fn(async () => ({ ok: true, text: "done" }));
  let behind = 2;
  const r = new Runner({ root: dir, turns: { load: async () => null, save: async () => {} }, sync: async () => ({ project: "p", jobs: [job] }), report: async (_i, x) => { reports.push(x); }, busy: async () => false, behind: async () => behind, send, log: () => {} });
  await r.tick(); await r.idle(); await r.tick(); await r.idle();
  expect(reports).toEqual([{ status: "waiting", behind: 2 }]);
  expect(send).not.toHaveBeenCalled();
  behind = 0;
  await r.tick(); await r.idle();
  expect(send).toHaveBeenCalledOnce();
});

test("แก้อัตโนมัติ: แตก branch ใหม่ ไม่ทับงานค้าง และขอปัญหาเฉพาะตอนว่าง", async () => {
  const dir = tmp(); cpSync(demo, dir, { recursive: true });
  const run = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: dir, encoding: "utf8" });
  run("init", "-q"); run("add", "-A"); run("commit", "-qm", "1");
  expect(await prepareBranch(dir, "abcd1234-zz")).toBe("awflow/bug-abcd1234");
  writeFileSync(path.join(dir, "dirty.txt"), "x");
  await expect(prepareBranch(dir, "efgh5678")).rejects.toThrow();

  const asked: (boolean | undefined)[] = [], done = vi.fn(async () => {});
  let release = () => {};
  const fix = vi.fn(() => new Promise<{ ok: boolean; text: string }>((r) => { release = () => r({ ok: true, text: "ok" }); }));
  let given = false;
  const r = new Runner({ root: dir, turns: { load: async () => null, save: async () => {} }, report: async () => {}, busy: async () => false, send: vi.fn(), log: () => {}, autofix: () => true, fix, fixed: done,
    sync: async (req) => { asked.push(req.autofix); const out = given ? { project: "p", jobs: [] } : { project: "p", jobs: [], fix: { id: "i", title: "t", detail: "" } }; given = true; return out; } });
  await r.tick();
  await r.tick();
  release(); await r.idle();
  expect(asked.slice(0, 2)).toEqual([true, undefined]);
  expect(fix).toHaveBeenCalledOnce();
  expect(done).toHaveBeenCalledWith("i", { ok: true, text: "ok" });
});

test("นับเฉพาะงานที่ AI-DLC เปิดจริง ไม่นับโฟลเดอร์ของตัวระบบ", async () => {
  const dir = tmp();
  mkdirSync(path.join(dir, "aidlc/spaces/default/intents/.aidlc-engine"), { recursive: true });
  expect(await intents(dir)).toEqual([]);
  mkdirSync(path.join(dir, "aidlc/spaces/default/intents/fix-1"));
  writeFileSync(path.join(dir, "aidlc/spaces/default/intents/fix-1/aidlc-state.md"), "x");
  expect(await intents(dir)).toEqual(["default/fix-1"]);
});
