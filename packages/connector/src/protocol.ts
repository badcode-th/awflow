/** สัญญาระหว่างตัวเชื่อมกับเว็บ ทั้งสองฝั่ง import จากไฟล์นี้ */
export interface SnapshotDoc {
  path: string;
  name: string;
  stage: string | null;
  sha: string;
  text: string;
}
export interface SnapshotStage {
  slug: string;
  name: string;
  number: string | null;
  state: string;
  inPlan: boolean;
  completedAt: string | null;
  revisions: number;
}
/** ขั้นที่ติดตั้งอยู่ในโปรเจกต์ รวมขั้นที่ทีมเพิ่มเอง */
export interface InstalledStage {
  slug: string;
  name: string;
  phase: string | null;
  /** ขั้นนี้ต้องใช้เอกสารจากขั้นเหล่านี้ แต่ละกลุ่มต้องมีอย่างน้อยหนึ่งขั้น */
  needs?: string[][];
}
export interface SnapshotEvent {
  id: string;
  type: string;
  at: string | null;
  stage: string | null;
  text: string | null;
}
/** gate ที่เปิดอยู่ตอนนี้ ระบุตัวด้วยเลขคำถามของ AI-DLC (หรือเวลาเปิด ถ้าไม่มีเลข) */
export interface SnapshotGate {
  key: string;
  stage: string;
  openedAt: string | null;
  round: number;
  digest: string;
  docs: { path: string; name: string; sha: string }[];
  /** stage คือ gate ปกติ, plan คือแผนเขียนโค้ด, unit คือ Unit ที่ทำเสร็จ */
  kind: "stage" | "plan" | "unit";
  unit: string | null;
  /** ข้อความที่ agent แสดงตอนถาม เช่น ผลทดสอบของ Unit */
  context: string | null;
}
/** คำถามที่ agent รอคำตอบ ระบุตัวด้วย Question Id ของ AI-DLC */
export interface SnapshotQuestion {
  key: string;
  /** Question Type ของ AI-DLC เช่น stage-question, summary-confirmation, answer-mode หรือ "chat" เมื่อ agent หยุดรอโดยไม่มีคำถามในบันทึก */
  type: string;
  stage: string | null;
  unit: string | null;
  askedAt: string | null;
  /** เปลี่ยนเมื่อสิ่งที่คนต้องอ่านก่อนตอบเปลี่ยน */
  digest: string;
  /** ข้อความล่าสุดของ agent ในแชตที่ถาม เป็น Markdown */
  context: string | null;
  items: SnapshotQuestionItem[];
}
export interface SnapshotQuestionItem {
  /** Q1, Q2 หรือ "answer" เมื่อมีข้อเดียว */
  key: string;
  title: string;
  body: string;
  options: { value: string; label: string }[];
  multi: boolean;
}
/** เรื่องที่ปิดไปแล้วตามบันทึกของ AI-DLC */
export interface SnapshotClosed {
  key: string;
  outcome: "approved" | "changed" | "answered" | "closed";
  at: string | null;
}
export interface SnapshotCommit {
  sha: string;
  subject: string;
  author: string;
  at: string;
  files: string[];
  /** ชื่อใน SnapshotRepo ไม่มีเมื่อเป็นตัวเชื่อมรุ่นเก่า */
  repo?: string;
  /** commit อยู่บน remote แล้วตามที่ git บนเครื่องรู้ */
  pushed?: boolean;
}
/** repo หนึ่งของโปรเจกต์ web ไม่มีชื่อผู้ใช้หรือรหัสผ่าน */
export interface SnapshotRepo {
  name: string;
  /** ที่อยู่เทียบกับโฟลเดอร์โปรเจกต์ */
  path: string;
  /** มีโฟลเดอร์ aidlc/ */
  docs: boolean;
  code: boolean;
  /** missing คืออยู่ในรายการของ AI-DLC แต่ยังไม่ได้ clone บนเครื่องนี้ */
  state: "ok" | "no-git" | "missing";
  web: string | null;
  /** null เมื่อไม่รู้ว่าเป็นเว็บแบบไหน จึงทำลิงก์ได้แค่หน้า repo */
  host: "github" | "gitlab" | null;
  branch: string | null;
}
/** branch หนึ่งของงานที่ถูก push แล้ว */
export interface SnapshotPush {
  repo: string;
  branch: string;
  sha: string | null;
  at: string | null;
  /** chat คือเห็นผล git push ในแชตของ agent, aidlc คือบันทึกของ AI-DLC, git คือพบ commit ของงานบน remote */
  source: "chat" | "aidlc" | "git";
  merged: boolean;
  commits: { sha: string; subject: string; author: string; at: string }[];
}
/** merge request ของ GitLab หรือ pull request ของ GitHub */
export interface SnapshotRequest {
  repo: string;
  number: number;
  branch: string | null;
  /** true เมื่อเห็น commit ที่ merge แล้ว นอกนั้นไม่รู้ว่าเปิดหรือปิดอยู่ */
  merged: boolean;
}
export interface SnapshotUnit {
  name: string;
  dependsOn: string[];
  /** ขั้นของ Unit ที่อยู่ในแผน done เมื่อบันทึกยืนยันว่าผ่านแล้ว doing เมื่อมีเอกสารแล้วแต่ยังไม่ผ่าน */
  stages: { slug: string; state: "done" | "doing" | "todo" }[];
  commits: SnapshotCommit[];
  uncommitted: string[];
}
/** ข้อกำหนดหนึ่งข้อกับที่ที่มันถูกนำไปทำ อ่านจาก traceability.json ของแต่ละขั้น */
export interface SnapshotTrace {
  id: string;
  title: string | null;
  links: { stage: string; unit: string | null; status: string; target: string | null }[];
}
export interface WorkSnapshot {
  space: string;
  dir: string;
  label: string;
  description: string | null;
  scope: string | null;
  lifecycle: string;
  completed: number;
  planned: number;
  currentStage: { slug: string; name: string } | null;
  lastActivity: string | null;
  hasSession: boolean;
  owner: string | null;
  openQuestions: string[];
  issues: string[];
  phases: { id: string; name: string; stages: SnapshotStage[] }[];
  events: SnapshotEvent[];
  docs: SnapshotDoc[];
  gates: SnapshotGate[];
  questions: SnapshotQuestion[];
  /** ปิดใน 200 เหตุการณ์ล่าสุด ทั้ง gate และคำถาม */
  closed: SnapshotClosed[];
  units: SnapshotUnit[];
  trace: SnapshotTrace[];
  /** ไม่มีเมื่อเป็นตัวเชื่อมรุ่นเก่าหรือเปิดด้วย --no-commits */
  pushes?: SnapshotPush[];
  requests?: SnapshotRequest[];
}
export interface DeliveryJob {
  id: string;
  /** answer ใช้ gateKey เป็น key ของคำถาม และ stage เป็น "" ได้ */
  kind: "approve" | "change" | "answer";
  space: string;
  dir: string;
  stage: string;
  gateKey: string;
  digest: string;
  message: string;
  /** คนบนเว็บให้ส่งเลย แม้แชตยังเปิดอยู่ */
  force?: boolean;
}
export interface ConnectorEvent {
  space: string;
  dir: string;
  stage: string | null;
  kind: "agent_started" | "agent_finished" | "error";
  text: string;
  at: string;
}
export interface WikiFile {
  path: string;
  sha: string;
  mtime: string;
}
export interface WikiText {
  path: string;
  sha: string;
  text: string;
}
export interface WikiSync {
  files: WikiFile[];
  skipped: number;
  texts: WikiText[];
}
export interface ImageFile {
  path: string;
  sha: string;
  mtime: string;
  type: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
}
export interface ImageBytes { path: string; sha: string; bytes: string }
export interface ImageSync { files: ImageFile[]; skipped: number; bytes: ImageBytes[] }
export interface SyncRequest {
  /** เจ้าของเครื่องยอมให้เปิดงานแก้ bug เอง และตอนนี้ว่าง */
  autofix?: boolean;
  aidlcVersion: string | null;
  build?: string;
  /** ตัวเชื่อมรุ่นเก่าไม่ส่ง */
  stages?: InstalledStage[];
  /** ขั้นที่เปิดใน aidlc/scopes/awflow.md เป็น null เมื่อยังไม่มีไฟล์ */
  plan?: string[] | null;
  repos?: SnapshotRepo[];
  works: WorkSnapshot[] | null;
  events: ConnectorEvent[];
  wiki?: WikiSync;
  images?: ImageSync;
}
export interface SyncResponse {
  project: string;
  jobs: DeliveryJob[];
  /** ปัญหาที่ให้เครื่องนี้เปิดงานแก้เอง มีเมื่อขอด้วย autofix เท่านั้น */
  fix?: FixJob;
  wikiNeed?: string[];
  imageNeed?: string[];
}
export type DeliveryReport =
  | { status: "sent" }
  /** แชตยังเปิดอยู่ ยังไม่ส่ง */
  | { status: "waiting"; behind?: number }
  | { status: "finished" }
  | { status: "failed"; error: string }
  | { status: "stale"; error: string };

export interface FixJob { id: string; title: string; detail: string }
