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
}
export interface DeliveryJob {
  id: string;
  kind: "approve" | "change";
  space: string;
  dir: string;
  stage: string;
  gateKey: string;
  digest: string;
  message: string;
}
export interface ConnectorEvent {
  space: string;
  dir: string;
  stage: string | null;
  kind: "agent_started" | "agent_finished" | "error";
  text: string;
  at: string;
}
export interface SyncRequest {
  aidlcVersion: string | null;
  works: WorkSnapshot[] | null;
  events: ConnectorEvent[];
}
export interface SyncResponse {
  project: string;
  jobs: DeliveryJob[];
}
export type DeliveryReport =
  | { status: "sent" }
  | { status: "finished" }
  | { status: "failed"; error: string }
  | { status: "stale"; error: string };
