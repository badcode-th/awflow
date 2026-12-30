import { beforeEach, expect, test } from "vitest";
import type { WorkSnapshot } from "../packages/connector/src/protocol";
import { changedSince, readinessLevel, stageGaps } from "@/lib/readiness";
import type { Readiness } from "@/lib/types";
import { unitDone, waitsFor } from "@/lib/units";
import type { User } from "@/server/auth";
import { ingest } from "@/server/core";
import { json, sql } from "@/server/db";
import { gateDetail, gateItems } from "@/server/views";

const none: Readiness = { questions: [], gaps: [], approved: 1, changed: [] };
const finding = { id: "R-1", severity: "Minor", where: "", text: "", action: "", open: true };

test("สามผลของการ์ด", () => {
  expect(readinessLevel(none, [])).toBe("ready");
  expect(readinessLevel({ ...none, gaps: null }, [{ ready: true, findings: [{ ...finding, open: false }] }])).toBe("ready");
  expect(readinessLevel(none, [{ ready: true, findings: [finding] }])).toBe("look");
  expect(readinessLevel({ ...none, gaps: [{ id: "FR1", title: null }] }, [])).toBe("look");
  expect(readinessLevel({ ...none, changed: [{ path: "a", name: "a", stage: "s", gateId: "g", removed: false }] }, [])).toBe("look");
  expect(readinessLevel(none, [{ ready: false, findings: [] }])).toBe("not");
  expect(readinessLevel({ ...none, questions: [{ id: "q", title: "?" }] }, [])).toBe("not");
});
test("นับข้อกำหนดที่ขาดเฉพาะของขั้นและ Unit นี้", () => {
  const trace = [{ id: "FR1", title: "a", links: [{ stage: "user-stories", unit: null, status: "GAP" }, { stage: "functional-design", unit: "u1", status: "OK" }] }, { id: "FR2", title: null, links: [{ stage: "functional-design", unit: "u2", status: "gap" }] }];
  expect(stageGaps(trace, "functional-design", "u1")).toEqual([]);
  expect(stageGaps(trace, "functional-design", null)).toEqual([{ id: "FR2", title: null }]);
  expect(stageGaps(trace, "nfr-design", null)).toBeNull();
});
test("เทียบเฉพาะขั้นก่อนหน้า ไม่นับไฟล์คำถามและผลตรวจ", () => {
  const doc = (path: string, sha: string) => ({ path, name: path, sha });
  const approved = [{ id: "g1", stage: "a", docs: [doc("a.md", "1"), doc("same.md", "1"), doc("gone.md", "1"), doc("a-questions.md", "1"), doc("x/reviews/review-01.md", "1")] }, { id: "g3", stage: "c", docs: [doc("c.md", "1")] }];
  const now = [doc("a.md", "2"), doc("same.md", "1"), doc("a-questions.md", "2"), doc("c.md", "2")];
  expect(changedSince(approved, now, ["a", "b", "c"], "b").map((x) => [x.path, x.gateId, x.removed])).toEqual([["a.md", "g1", false], ["gone.md", "g1", true]]);
});
test("Unit เริ่มได้เมื่อ Unit ที่ต้องรอเสร็จแล้ว", () => {
  const unit = (name: string, dependsOn: string[], ...states: ("done" | "doing" | "todo")[]) => ({ name, dependsOn, stages: states.map((state, i) => ({ slug: `s${i}`, state })) });
  const all = [unit("a", [], "done", "done"), unit("b", [], "done", "doing"), unit("c", ["a"], "todo"), unit("d", ["a", "b"], "todo"), unit("e", [])];
  expect(all.map((u) => waitsFor(u, all))).toEqual([[], [], [], ["b"], []]);
  expect(all.map(unitDone)).toEqual([true, false, false, false, false]);
});

const po: User = { id: "po", name: "po", username: "po", is_admin: false };
const T = (h: number) => `2026-12-29T0${h}:00:00.000Z`;
beforeEach(async () => {
  await sql("truncate users, projects, machines cascade");
  await sql("insert into users (id,username,name,password_hash) values ('po','po','po','x')");
  await sql("insert into projects (id,name,rules) values ('p','P','[]')");
  await sql("insert into members (project_id,user_id,is_admin,roles) values ('p','po',false,$1)", [json(["PO"])]);
  await sql("insert into machines (id,project_id,name,token_hash,last_seen_at) values ('m1','p','m1','m1',now())");
});
function work(o: { at: string; req: string; gate: "requirements-analysis" | "user-stories" | null; approved?: boolean; ask?: boolean }): WorkSnapshot {
  const docs = [{ path: "aidlc/requirements.md", name: "requirements.md", stage: "requirements-analysis", sha: o.req, text: o.req }, { path: "aidlc/stories.md", name: "stories.md", stage: "user-stories", sha: "s1", text: "s1" }];
  const mine = docs.filter((d) => d.stage === o.gate).map(({ path, name, sha }) => ({ path, name, sha }));
  const stage = (slug: string) => ({ slug, name: slug, number: null, state: "in-progress", inPlan: true, completedAt: null, revisions: 0 });
  return {
    space: "default", dir: "w1", label: "งาน", description: null, scope: null, lifecycle: "in-flight", completed: 0, planned: 2, currentStage: null, lastActivity: o.at, hasSession: true, owner: null,
    openQuestions: [], units: [], issues: [], closed: [], docs,
    phases: [{ id: "inception", name: "Inception", stages: [stage("requirements-analysis"), stage("user-stories")] }] as unknown as WorkSnapshot["phases"],
    trace: [{ id: "FR1", title: "x", links: [{ stage: "user-stories", unit: null, status: "GAP", target: null }] }],
    events: o.approved ? [{ id: "e", type: "GATE_APPROVED", at: T(2), stage: "requirements-analysis", text: null }] : [],
    questions: o.ask ? [{ key: "q1", type: "stage-question", stage: "user-stories", unit: null, askedAt: T(3), digest: "q", context: null, items: [{ key: "Q1", title: "ถามอะไร", body: "", multi: false, options: [] }] }, { key: "q2", type: "stage-question", stage: "domain-design", unit: null, askedAt: T(3), digest: "q", context: null, items: [{ key: "Q1", title: "ขั้นอื่น", body: "", multi: false, options: [] }] }] : [],
    gates: o.gate ? [{ kind: "stage", unit: null, context: null, key: `1:${o.gate}`, stage: o.gate, openedAt: o.gate === "user-stories" ? T(3) : T(1), round: 1, digest: mine[0].sha, docs: mine }] : [],
  };
}
test("เตือนเมื่อเอกสารต้นทางไม่ใช่ฉบับที่อนุมัติ และหายเมื่อกลับเป็นฉบับเดิม", async () => {
  await ingest("p", "m1", [work({ at: T(1), req: "r1", gate: "requirements-analysis" })]);
  const first = (await gateItems(po))[0].id;
  expect((await gateDetail(po, first)).readiness).toEqual({ questions: [], gaps: null, approved: 0, changed: [] });
  await ingest("p", "m1", [work({ at: T(3), req: "r1", gate: "user-stories", approved: true, ask: true })]);
  const second = (await gateItems(po))[0].id;
  const r = (await gateDetail(po, second)).readiness!;
  expect([r.approved, r.changed, r.gaps?.map((x) => x.id), r.questions.map((x) => x.title)]).toEqual([1, [], ["FR1"], ["ถามอะไร"]]);
  await ingest("p", "m1", [work({ at: T(4), req: "r2", gate: "user-stories", approved: true })]);
  expect((await gateDetail(po, second)).readiness).toMatchObject({ questions: [], changed: [{ path: "aidlc/requirements.md", stage: "requirements-analysis", gateId: first, removed: false }] });
  await ingest("p", "m1", [work({ at: T(5), req: "r1", gate: "user-stories", approved: true })]);
  expect((await gateDetail(po, second)).readiness!.changed).toEqual([]);
  expect((await gateDetail(po, first)).readiness).toBeNull();
});
