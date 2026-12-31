import type { Requirement, Rule, StageInfo } from "./stages";
import type { SnapshotCommit, SnapshotEvent, SnapshotPush, SnapshotQuestionItem, SnapshotRepo, WorkSnapshot } from "../../packages/connector/src/protocol";

/** username แยกคนที่ชื่อซ้ำกัน */
export interface Person { id: string; name: string; username: string }
export interface DocRef { path: string; name: string; stage: string | null; sha: string }
export interface Me { id: string; name: string; username: string; isAdmin: boolean; isAuditor: boolean; mustSetupTotp: boolean; email: string | null; emailOn: boolean; mailAvailable: boolean }
export interface TotpState { enabled: boolean; available: boolean; recoveryLeft: number }
export interface GateItem {
  id: string; workId: string; work: string; project: string; projectId: string; demo: boolean; stage: string; round: number; version: number;
  /** plan คือแผนเขียนโค้ด unit คือ Unit ที่ทำเสร็จ ใช้ผู้อนุมัติชุดเดียวกับขั้นนั้น */
  kind: "stage" | "plan" | "unit"; unit: string | null;
  openedAt: string; closedAt: string | null; outcome: string | null; docCount: number;
  approvals: { roles: Requirement; by: { name: string; at: string } | null }[];
  canDecide: boolean; mine: boolean;
  /** ส่งผลที่ค้างซ้ำได้ไหม: ผู้ดูแลโปรเจกต์หรือคนที่มีบทบาท */
  canRetry: boolean;
  /** ใส่ความเห็นได้ไหม: เฉพาะสมาชิกโปรเจกต์ */
  canComment: boolean;
  /** ทำไมคนที่มีบทบาทตรงถึงกดอนุมัติไม่ได้: เป็นเจ้าของงาน หรือใช้สิทธิ์ของตัวเองกับฉบับนี้ไปแล้ว */
  blocked: "owner" | "used" | null;
  /** ชื่อคนที่มอบบทบาทให้ ถ้าคนนี้กดได้เพราะรับมอบเท่านั้น */
  onBehalfOf: string | null;
  delivery: { id: string; kind: "approve" | "change"; status: "held" | "queued" | "sent" | "confirmed" | "failed" | "stale"; error: string | null; sent_at: string | null; confirmed_at: string | null; chatOpen?: boolean; behind?: number } | null;
  machine: string | null; online: boolean; lastSeenAt: string | null;
}
/** ความเห็นที่ติดกับย่อหน้าหนึ่งของเอกสารฉบับหนึ่ง quote คือข้อความย่อหน้านั้น */
export interface DocComment { id: string; path: string; sha: string; block: number; quote: string; name: string; mine: boolean; body: string; at: string; sent: boolean }
/** ข้อเท็จจริงสำหรับการ์ดพร้อมส่งต่อ gaps เป็น null เมื่อขั้นนี้ไม่ได้บันทึกว่าครอบคลุมข้อไหน approved คือจำนวนขั้นก่อนหน้าที่มีฉบับอนุมัติให้เทียบ */
export interface Readiness {
  questions: { id: string; title: string }[];
  gaps: { id: string; title: string | null }[] | null;
  approved: number;
  changed: { path: string; name: string; stage: string; gateId: string; removed: boolean }[];
}
export interface GateDetail extends GateItem {
  /** null เมื่อขั้นนี้ปิดไปแล้ว */
  readiness: Readiness | null;
  digest: string; owner: string | null; myRoles: string[]; hasPrevious: boolean; context: string | null;
  comments: DocComment[];
  images: { path: string; name: string }[];
  docs: { path: string; name: string; sha: string; text: string; previous: string | null }[];
  decisions: { serial: number; name: string; behalf: string | null; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; current: boolean; at: string }[];
}
export interface QuestionItem {
  id: string; workId: string; work: string; project: string; projectId: string; demo: boolean;
  type: string; stage: string | null; unit: string | null; title: string; count: number;
  askedAt: string; closedAt: string | null; outcome: string | null;
  /** คนที่มีบทบาทในโปรเจกต์ หรือเจ้าของงาน */
  canAnswer: boolean;
  answer: { id: string; serial: number; name: string; at: string; status: "held" | "queued" | "sent" | "confirmed" | "failed" | "stale"; error: string | null; chatOpen?: boolean; behind?: number } | null;
  machine: string | null; online: boolean; lastSeenAt: string | null;
}
export interface AnswerInput { key: string; values: string[]; text: string }
export interface QuestionDetail extends QuestionItem {
  digest: string; owner: string | null; context: string | null; items: SnapshotQuestionItem[];
  /** คำตอบที่ส่งไปแล้วสำหรับคำถามฉบับนี้ */
  given: AnswerInput[] | null;
  forwards: { from: string; to: string; note: string | null; at: string }[];
  /** คนที่ตอบคำถามนี้ได้ */
  candidates: Person[];
}
export interface WorkItem {
  id: string; projectId: string; project: string; demo: boolean; label: string; lifecycle: string; completed: number; planned: number;
  stage: string | null; lastActivity: string | null; owner: string | null; responsible: string | null; questions: number; question: QuestionItem | null; gate: GateItem | null; machine: string | null; updatedAt: string;
}
export interface WorkEvent extends Omit<SnapshotEvent, "at"> { at: string | null; source: "aidlc" | "connector"; machine: string | null }
export type RepoItem = SnapshotRepo;
/** url เป็น null เมื่อยังไม่ push หรือไม่รู้ที่อยู่เว็บของ repo */
export interface CommitItem extends SnapshotCommit { url: string | null }
export interface WorkPush extends Omit<SnapshotPush, "sha" | "commits"> { repoUrl: string | null; host: SnapshotRepo["host"]; url: string | null; findUrl: string | null; commits: (SnapshotPush["commits"][number] & { url: string | null })[] }
export interface WorkRequest { repo: string; host: SnapshotRepo["host"]; number: number; branch: string | null; merged: boolean; url: string | null }
export interface WorkDetail extends WorkItem {
  units: (Omit<WorkSnapshot["units"][number], "commits"> & { commits: CommitItem[] })[];
  /** null เมื่อตัวเชื่อมไม่ได้ส่งข้อมูล Git มา */
  pushes: WorkPush[] | null; requests: WorkRequest[]; trace: WorkSnapshot["trace"];
  description: string | null; scope: string | null; phases: WorkSnapshot["phases"]; docs: DocRef[]; openQuestions: string[]; issues: string[];
  decisions: { serial: number; stage: string; name: string; behalf: string | null; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; at: string }[];
  events: WorkEvent[];
  /** มีอีกเครื่องเปิดแชตของงานนี้ด้วย คำตอบยังเข้าเครื่อง from จนกว่าเจ้าของเครื่อง to จะกดย้าย */
  otherChat: { from: string; to: string; canMove: boolean } | null;
}
export interface ProjectItem { id: string; name: string; demo: boolean; isAdmin: boolean; works: WorkItem[];
  /** null เมื่อยังไม่มีเครื่องไหนส่งรายการ repo มา */
  repos: RepoItem[] | null }
export interface Overview { gates: GateItem[]; questions: QuestionItem[]; works: WorkItem[]; chart: { day: string; approve: number; change: number }[]; waiting: RoleWait[]; speed: DeliverySpeed }
/** การส่งใน 30 วัน นับจากตอนที่ผลพร้อมส่ง chat คือถึงแชต agent คือ AI-DLC บันทึกแล้ว */
export interface DeliverySpeed { sent: number; chatSeconds: number | null; withinMinute: number; confirmed: number; agentSeconds: number | null }
/** เวลาที่เรื่องรอแต่ละบทบาทใน 30 วันล่าสุด */
export interface RoleWait { role: string; open: number; oldest: string | null; done: number; medianHours: number | null }
export interface HistoryItem {
  serial: number; name: string; behalf: string | null; roles: string[]; kind: "approve" | "change"; note: string | null; version: number; code: string; at: string;
  gateId: string; stage: string; workId: string; work: string; project: string; demo: boolean; delivery: string | null; confirmedAt: string | null;
}
/** หน้าหนึ่งของรายการยาว total คือจำนวนทั้งหมดตามตัวกรอง */
export interface Paged<T> { items: T[]; total: number }
export interface HistoryPage extends Paged<HistoryItem> { people: Person[] }
/** ใครส่งอะไรเข้า agent ในเครื่องนี้ได้ choices คือกดเลือกได้แต่ข้อความพิมพ์เองต้องให้เจ้าของเครื่องดูก่อน */
export type Accepts = "all" | "choices" | "ask";
export interface MyMachine { id: string; name: string; project: string; online: boolean; lastSeenAt: string | null; accepts: Accepts; outdated: boolean }
/** ข้อความที่รอเจ้าของเครื่องกดยอมให้ส่ง */
export interface HeldItem { id: string; type: "delivery" | "answer"; from: string; message: string; work: string; project: string; machine: string; at: string; href: string }
export interface MyMachines { machines: MyMachine[]; held: HeldItem[] }
export interface Delegation {
  id: string; from: { id: string; name: string }; to: { id: string; name: string }; project: { id: string; name: string };
  startsAt: string; endsAt: string; endedAt: string | null; state: "upcoming" | "active" | "ended";
}
export interface MyDelegations {
  given: Delegation[]; received: Delegation[];
  /** โปรเจกต์ที่ฉันมีบทบาท และคนที่มอบให้ได้ */
  projects: { id: string; name: string; roles: string[]; people: Person[] }[];
}
/** กฎกลาง: โปรเจกต์เพิ่มความเข้มได้ แต่ลดไม่ได้ */
export interface OrgRules { rules: Rule[]; lockOwner: boolean; lockRoles: boolean;
  /** นาทีที่ไม่ได้ใช้แล้วต้องเข้าใหม่ null คือไม่กำหนด */
  idleMinutes: number | null;
  /** ถามรหัสผ่านก่อนอนุมัติทุกครั้ง */
  confirmPassword: boolean;
  requireTotp: boolean;
  /** IP หรือช่วง IP ที่เข้าได้ ว่างคือทุกที่ */
  allowedNetworks: string[];
  /** เก็บบันทึกตรวจสอบกี่วัน null คือตลอดไป */
  auditKeepDays: number | null }
/** used คือจำนวนที่ถูกใช้อยู่ ทั้งคนและกฎ ลบได้เมื่อเป็น 0 */
export interface OrgRole { name: string; used: number }
export interface Notice { id: string; kind: "gate" | "question" | "held" | "failed" | "changed" | "delegated" | "handover" | "reminder" | "overdue"; body: string; href: string; at: string; readAt: string | null;
  /** ขั้นหรือคำถามที่แจ้งถึง ไม่มีเมื่อเป็นเรื่องอื่นหรือถูกลบไปแล้ว */
  gate: { stage: string; kind: string; unit: string | null } | null; question: { type: string; stage: string | null } | null; project: string | null;
  /** ขั้นหรือคำถามนั้นปิดไปแล้ว ไม่มีใครต้องทำอะไรต่อ */
  closed: boolean }
export interface ApiToken { id: string; name: string; createdBy: string; createdAt: string; lastUsedAt: string | null; expiresOn: string | null; projectIds: string[] | null }
export interface RuleSet {
  id: string; name: string; rules: Rule[]; createdAt: string; updatedAt: string;
  builtIn?: boolean; description?: string; recommended?: boolean; forbidden?: boolean;
  policy?: ApprovalPolicy;
}

export interface DocTemplate { name: string; body: string; updatedAt: string; updatedBy: string }
/** unread และ all นับทุกเรื่องของคนนั้น ส่วน total นับเฉพาะที่ตรงกับตัวกรอง */
export interface Notices { unread: number; all: number; total: number; items: Notice[] }
export interface Webhook { id: string; url: string; events: WebhookEvent[]; enabled: boolean; lastAt: string | null; lastError: string | null }
export type WebhookEvent = "gate.opened" | "gate.closed" | "question.opened" | "delivery.failed" | "waiting.reminder" | "issue.opened";
export interface MachineItem { id: string; name: string; owner: string | null; agent: string; aidlcVersion: string | null; lastSeenAt: string | null; project: string; online: boolean; outdated: boolean;
  /** งานล่าสุดที่พบแชตของ agent บนเครื่องนี้ */
  workId: string | null }
/** machineId คือรหัสที่เครื่องจะได้เมื่อใช้ code นี้จับคู่ */
export interface PairCode { code: string; machineId: string }
export interface StatusView { mail?: { available: boolean; waiting: number; lastError: string | null }; stuck: GateItem[]; machines: MachineItem[] }
/** ขั้นที่โปรเจกต์เปิดใช้ on เป็น null เมื่อยังไม่เคยตั้ง */
export interface ProjectPlan { on: string[] | null; at: string | null; by: string | null; stages: StageInfo[]; machines: { id: string; name: string; current: boolean }[] }
export interface ProjectAdmin {
  id: string; name: string; demo: boolean; rules: Rule[]; policy: ApprovalPolicy;
  /** ขั้นที่ทีมเพิ่มเอง นอกจากขั้นมาตรฐาน */
  stages: StageInfo[];
  plan: ProjectPlan;
  org: OrgRules; webhooks: Webhook[];
  members: { id: string; name: string; username: string; isAdmin: boolean; roles: string[]; disabled: boolean; machines: number }[];
  others: { id: string; name: string; username: string }[]; machines: MachineItem[];
}

export interface ApiToken {
  id: string; name: string; createdBy: string; createdAt: string; lastUsedAt: string | null;
  expiresOn: string | null; projectIds: string[] | null;
}
export interface RuleSet {
  id: string; name: string; rules: Rule[]; createdAt: string; updatedAt: string;
  builtIn?: boolean; description?: string; recommended?: boolean; forbidden?: boolean;
  policy?: ApprovalPolicy;
}

export interface WikiItem { path: string; title: string; updatedAt: string; workId: string | null; work: string | null }
export interface WikiIndex { docs: WikiItem[]; skipped: number; images: string[] }
export interface WikiGraph { links: [from: string, to: string][] }
export interface WikiDoc extends WikiItem {
  text: string;
  machine: string | null;
  backlinks: { path: string; title: string; text: string }[];
}
export interface WikiHit {
  path: string;
  title: string;
  inTitle: boolean;
  lines: { text: string; at: number }[];
}

/** ค่าเริ่มต้นเป็น false ทั้งคู่ เปิดเมื่อทีมมีคนไม่พอแบ่งหน้าที่เท่านั้น */
export interface ApprovalPolicy { ownerCanApprove: boolean; oneManyRoles: boolean }

export interface AccountItem {
  id: string; name: string; username: string; isAdmin: boolean; disabledAt: string | null; lastSeenAt: string | null; createdAt: string;
  isAuditor: boolean; expiresOn: string | null; email: string | null; emailOn: boolean;
  projects: { id: string; name: string; isAdmin: boolean; roles: string[] }[];
}
export interface AccountDetail extends AccountItem {
  /** เปิดยืนยันตัวตนสองชั้นอยู่ */
  totp: boolean;
  openWorks: { id: string; label: string; project: string; projectId: string; responsible: string | null; responsibleId: string | null; candidates: Person[] }[];
  sessions: number; machines: { id: string; name: string; project: string; online: boolean }[];
  /** จำนวนคำอนุมัติหรือคำขอแก้ไขของคนนี้ที่ยังส่งไม่ถึง agent */
  waiting: number;
  /** โปรเจกต์ที่คนนี้เป็นผู้ดูแลที่ยังใช้งานได้เพียงคนเดียว ถ้าปิดบัญชี คนที่กดปิดจะเป็นผู้ดูแลแทน */
  soleAdminOf: { id: string; name: string }[];
}
export interface DisableResult { sessions: number; machines: number; stopped: number; tookOver: string[] }

export type AuditTopic = "login" | "account" | "member" | "rule" | "machine" | "role" | "webhook" | "work" | "token" | "issue";
export type AuditAction =
  | "intake_created" | "intake_revoked" | "issue_triaged" | "autofix_on" | "autofix_off"
  | "login" | "login_failed" | "logout"
  | "account_created" | "account_updated" | "account_disabled" | "account_enabled" | "password_changed" | "password_reset"
  | "account_expired" | "account_recovered"
  | "totp_enabled" | "totp_disabled" | "totp_reset" | "audit_retention"
  | "invite_created" | "invite_revoked" | "invite_accepted"
  | "project_created" | "member_added" | "member_updated" | "member_removed"
  | "rule_updated" | "policy_updated" | "org_rules_updated" | "role_added" | "role_renamed" | "role_removed"
  | "machine_paired" | "machine_revoked" | "machine_accepts" | "message_released" | "message_declined"
  | "work_machine_moved"
  | "delegation_created" | "delegation_ended" | "webhook_created" | "webhook_updated" | "webhook_deleted" | "work_handed_over"
  | "token_created" | "token_revoked" | "rule_set_created" | "rule_set_updated" | "rule_set_deleted" | "rule_set_applied" | "rule_set_imported"
  | "template_saved" | "template_deleted" | "plan_saved" | "context_repo_saved" | "context_repo_removed";
export interface AuditItem {
  id: number; at: string; actorId: string | null; actor: string; topic: AuditTopic; action: AuditAction;
  /** ชื่อคน เครื่อง หรือรหัสขั้น (slug) ที่ถูกกระทำ เก็บเป็นข้อความเพื่อให้อ่านได้แม้ของจริงเปลี่ยนชื่อไปแล้ว */
  target: string | null; projectId: string | null; project: string | null;
  /** ค่าก่อนและหลังของช่องที่เปลี่ยน ไม่มีรหัสผ่านหรือกุญแจ */
  detail: Record<string, unknown>;
  /** มีค่าเมื่อตั้ง AWFLOW_TRUST_PROXY ไว้เท่านั้น */
  ip: string | null;
}
export interface AuditCheck { ok: boolean; checked: number; from: number | null; brokenAt: number | null; head: string | null }
export interface AuditPage extends Paged<AuditItem> { next: number | null; actors: { id: string; name: string; username: string | null }[] }

export type IssueStatus = "new" | "accepted" | "closed" | "dismissed";
export interface IssueItem { id: string; projectId: string; project: string; title: string; detail: string; source: string; status: IssueStatus; count: number; firstAt: string; lastAt: string; handledBy: string | null; autoNote: string | null; canTriage: boolean }
export interface IssueList { items: IssueItem[]; intake: { projectId: string; project: string; on: boolean; autofix: boolean }[] }
