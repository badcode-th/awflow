import type { Requirement, Rule } from "./stages";
import type { SnapshotEvent, WorkSnapshot } from "../../packages/connector/src/protocol";

export interface DocRef { path: string; name: string; stage: string | null; sha: string }
export interface Me { id: string; name: string; username: string; isAdmin: boolean }
export interface GateItem {
  id: string; workId: string; work: string; project: string; projectId: string; demo: boolean; stage: string; round: number; version: number;
  openedAt: string; closedAt: string | null; outcome: string | null; docCount: number;
  approvals: { roles: Requirement; by: { name: string; at: string } | null }[];
  canDecide: boolean; mine: boolean;
  delivery: { id: string; kind: "approve" | "change"; status: "queued" | "sent" | "confirmed" | "failed" | "stale"; error: string | null; sent_at: string | null; confirmed_at: string | null } | null;
  machine: string | null; online: boolean; lastSeenAt: string | null;
}
export interface GateDetail extends GateItem {
  digest: string; owner: string | null; myRoles: string[]; hasPrevious: boolean;
  docs: { path: string; name: string; text: string; previous: string | null }[];
  decisions: { serial: number; name: string; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; current: boolean; at: string }[];
}
export interface WorkItem {
  id: string; projectId: string; project: string; demo: boolean; label: string; lifecycle: string; completed: number; planned: number;
  stage: string | null; lastActivity: string | null; owner: string | null; questions: number; gate: GateItem | null; machine: string | null; updatedAt: string;
}
export interface WorkEvent extends Omit<SnapshotEvent, "at"> { at: string | null; source: "aidlc" | "connector"; machine: string | null }
export interface WorkDetail extends WorkItem {
  description: string | null; scope: string | null; phases: WorkSnapshot["phases"]; docs: DocRef[]; openQuestions: string[]; issues: string[];
  decisions: { serial: number; stage: string; name: string; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; at: string }[];
  events: WorkEvent[];
}
export interface ProjectItem { id: string; name: string; demo: boolean; isAdmin: boolean; works: WorkItem[] }
export interface Overview { gates: GateItem[]; works: WorkItem[]; chart: { day: string; approve: number; change: number }[] }
export interface HistoryItem {
  serial: number; name: string; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; code: string; at: string;
  gateId: string; stage: string; workId: string; work: string; project: string; demo: boolean; delivery: string | null; confirmedAt: string | null;
}
export interface MachineItem { id: string; name: string; agent: string; aidlcVersion: string | null; lastSeenAt: string | null; project: string; online: boolean }
export interface StatusView { stuck: GateItem[]; machines: MachineItem[] }
export interface ProjectAdmin {
  id: string; name: string; demo: boolean; rules: Rule[];
  members: { id: string; name: string; username: string; isAdmin: boolean; roles: string[] }[];
  others: { id: string; name: string; username: string }[]; machines: MachineItem[];
}
