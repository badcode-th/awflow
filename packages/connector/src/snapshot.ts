/** แปลงโฟลเดอร์ aidlc/ เป็นภาพล่าสุดที่ส่งขึ้นเว็บ อ่านอย่างเดียว */
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { RootFs, scanWorkspace, type AuditEvent, type IntentDetail } from "../../reader/src/index";
import type { SnapshotDoc, SnapshotGate, WorkSnapshot } from "./protocol";

const MAX_DOC = 512 * 1024;
const MAX_EVENTS = 300;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const field = (e: AuditEvent, k: string) => e.fields.find(([key]) => key === k)?.[1] ?? null;

/** ตัดค่าที่หน้าตาเป็นรหัสลับออกก่อนส่งขึ้นเว็บ */
export function redact(s: string) {
  return s
    .replace(/\b(sk-[\w-]{12,}|glpat-[\w-]{12,}|gh[pousr]_\w{20,}|AKIA[0-9A-Z]{16}|xox[a-z]-[\w-]{10,})\b/g, "[ปิดบัง]")
    .replace(/\b(Bearer\s+)[\w.~+/-]{16,}=*/gi, "$1[ปิดบัง]")
    .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?)[^\s"',;]{6,}/gi, "$1[ปิดบัง]")
    .replace(/(\w+:\/\/[^\s:/@]+:)[^\s@/]+@/g, "$1[ปิดบัง]@");
}

export interface Binding { session: string; at: string }

/** แชตของแต่ละงาน ดูจากไฟล์ผูกแชตของ AI-DLC เลือกอันที่ผูกล่าสุด */
export async function readBindings(root: string): Promise<Map<string, Binding>> {
  const dir = path.join(root, "aidlc", ".aidlc-engine", "sessions");
  const out = new Map<string, Binding>();
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const m = /^([0-9a-f-]{36})\.binding\.json$/.exec(name);
    if (!m) continue;
    try {
      const b = JSON.parse(await readFile(path.join(dir, name), "utf8")) as { space?: string; intent?: string | null; boundAt?: string };
      if (!b.space || !b.intent) continue;
      const key = `${b.space}/${b.intent}`;
      const at = b.boundAt ?? "";
      if (!out.has(key) || out.get(key)!.at < at) out.set(key, { session: m[1], at });
    } catch {
      // ไฟล์กำลังถูกเขียน รอบหน้าอ่านใหม่
    }
  }
  return out;
}

export interface Scan { aidlcVersion: string | null; works: WorkSnapshot[]; sessions: Map<string, string> }

export async function snapshot(root: string): Promise<Scan> {
  const fs = new RootFs(root);
  const { snapshot: snap, details } = await scanWorkspace(fs, { preferredHarness: ".claude", cli: null });
  const bindings = await readBindings(root);
  const sessions = new Map<string, string>();
  const works: WorkSnapshot[] = [];
  for (const [key, d] of details) {
    const docs = await readDocs(fs, d);
    const gates = openGates(d, docs);
    // แชตที่ gate ถูกถามแม่นกว่าการผูกล่าสุด
    const asked = lastGateEvent(d, gates[0]?.stage);
    const session = (asked && field(asked, "Question Chat")) || bindings.get(key)?.session;
    if (session) sessions.set(key, session);
    works.push(toWork(d, docs, gates, Boolean(session)));
  }
  const inst = snap.installations.find((i) => i.harnessDir === snap.selectedInstallation);
  return { aidlcVersion: inst?.frameworkVersion ?? null, works, sessions };
}

async function readDocs(fs: RootFs, d: IntentDetail): Promise<SnapshotDoc[]> {
  const out: SnapshotDoc[] = [];
  for (const a of d.artifacts) {
    // memory.md เป็นสมุดจดของ agent ไม่ใช่เอกสารส่งต่อ
    if (a.kind !== "markdown" || a.name === "memory.md" || a.size > MAX_DOC) continue;
    const { text } = await fs.readText(a.path, MAX_DOC);
    out.push({ path: a.path, name: a.name, stage: a.stage, sha: sha(text), text: redact(text) });
  }
  return out;
}

const lastGateEvent = (d: IntentDetail, stage: string | undefined) =>
  stage ? d.events.filter((e) => e.type === "STAGE_AWAITING_APPROVAL" && e.stage === stage && !e.withdrawn).at(-1) : undefined;

function openGates(d: IntentDetail, docs: SnapshotDoc[]): SnapshotGate[] {
  return d.pending.filter((p) => p.kind === "approval-gate" && p.stage).map((p) => {
    const stage = p.stage!;
    const asked = lastGateEvent(d, stage);
    const mine = docs.filter((x) => x.stage === stage).map(({ path, name, sha }) => ({ path, name, sha })).sort((a, b) => a.path.localeCompare(b.path));
    const openedAt = asked?.timestamp ?? p.since;
    // การขอแก้ไขแต่ละครั้งเริ่มรอบใหม่ การถามซ้ำโดยไม่มีการแก้ไม่นับเป็นรอบ
    const round = 1 + d.events.filter((e) => e.type === "GATE_REJECTED" && e.stage === stage).length;
    return { key: `${round}:${openedAt ?? "unknown"}`, stage, openedAt, round, digest: sha(mine.map((x) => `${x.path}\0${x.sha}`).join("\n")), docs: mine };
  });
}

function toWork(d: IntentDetail, docs: SnapshotDoc[], gates: SnapshotGate[], hasSession: boolean): WorkSnapshot {
  const names = d.events.map((e) => field(e, "Git Name")).filter(Boolean);
  // ขั้นเตรียมระบบผ่านเองเสมอ ไม่นับเป็นความคืบหน้าของงาน
  const plan = d.phases.filter((p) => p.id !== "initialization").flatMap((p) => p.stages).filter((s) => s.inPlan && s.state !== "skipped");
  return {
    space: d.space, dir: d.dirName, label: d.label, description: d.description && redact(d.description), scope: d.scope, lifecycle: d.lifecycle,
    completed: plan.filter((s) => s.state === "completed").length, planned: plan.length, currentStage: d.currentStage, lastActivity: d.lastActivity,
    hasSession, owner: names.at(-1) ?? null,
    openQuestions: d.pending.filter((p) => p.kind !== "approval-gate").map((p) => redact(p.title)),
    issues: d.issues.filter((i) => i.severity !== "info").map((i) => i.message),
    phases: d.phases.map((p) => ({
      id: p.id, name: p.name,
      stages: p.stages.map((s) => ({ slug: s.slug, name: s.name, number: s.number, state: s.state, inPlan: s.inPlan, completedAt: s.completedAt, revisions: s.revisionCount })),
    })),
    events: d.events.filter((e) => !e.withdrawn).slice(-MAX_EVENTS).map((e) => ({
      id: e.id, type: e.type, at: e.timestamp, stage: e.stage,
      text: redactNull(field(e, "Feedback") ?? field(e, "Person Reply") ?? field(e, "User Input") ?? field(e, "Error") ?? field(e, "Details") ?? field(e, "Decision") ?? field(e, "Question")),
    })),
    docs, gates,
  };
}
const redactNull = (s: string | null) => (s === null ? null : redact(s).slice(0, 2000));
