import { beforeEach, expect, test } from "vitest";
import { sql, tx } from "@/server/db";
import { markNoticesRead, notices, notify } from "@/server/notifications";

beforeEach(async () => {
  await sql("truncate users,projects,machines cascade");
  for (const id of ["u", "other"]) await sql("insert into users (id,username,name,password_hash) values ($1,$1,$1,'x')", [id]);
  for (const p of ["p1", "p2"]) {
    await sql("insert into projects (id,name) values ($1,$2)", [p, `Project ${p}`]);
    await sql("insert into works (id,project_id,space,dir,data) values ($1,$2,'s',$1,$3::jsonb)", [`w-${p}`, p, JSON.stringify({ label: `Work ${p}` })]);
    for (let i = 0; i < 15; i++) {
      await sql("insert into gates (id,work_id,stage,gate_key,round,version,digest,docs,requirements,opened_at) values ($1,$2,'functional-design',$1,1,1,'d','[]','[]',now())", [`${p}-${i}`, `w-${p}`]);
      await tx((q) => notify(q, "u", "gate", `${p}-${i}:1`, `Work ${p}`, `/gates/${p}-${i}`));
    }
  }
  await sql("insert into questions (id,work_id,question_key,type,stage,digest,items,version,asked_at) values ('q','w-p1','k','chat','functional-design','d','[]',1,now())");
  await tx((q) => notify(q, "u", "question", "q:1", "Work p1", "/questions/q"));
  await tx((q) => notify(q, "u", "delegated", "gone", "Someone, Project", "/account"));
  await tx((q) => notify(q, "other", "gate", "p1-0:1", "Work p1", "/gates/p1-0"));
});

test("pages cover every notice of that person once", async () => {
  const seen: string[] = [];
  for (let offset = 0; offset < 40; offset += 10) { const d = await notices("u", {}, { limit: 10, offset }); expect(d.total).toBe(32); seen.push(...d.items.map((x) => x.id)); }
  expect(new Set(seen).size).toBe(32); expect(seen).toHaveLength(32);
});

test("a notice says which stage or question and project it is about, and survives a missing target", async () => {
  await sql("update gates set closed_at=now() where id='p2-4'");
  const { items } = await notices("u");
  expect(items.filter((x) => x.closed).map((x) => x.href)).toEqual(["/gates/p2-4"]);
  expect(items.find((x) => x.href === "/gates/p2-3")).toMatchObject({ gate: { stage: "functional-design", kind: "stage" }, question: null, project: "Project p2" });
  expect(items.find((x) => x.kind === "question")).toMatchObject({ gate: null, question: { type: "chat", stage: "functional-design" }, project: "Project p1" });
  expect(items.find((x) => x.kind === "delegated")).toMatchObject({ gate: null, question: null, project: null });
});

test("filters combine while the unread and all counts stay whole", async () => {
  await markNoticesRead("u", (await notices("u", { project: "p2" }, { limit: 5, offset: 0 })).items.map((x) => x.id));
  expect(await notices("u", { unread: true, project: "p2" })).toMatchObject({ unread: 27, all: 32, total: 10 });
  expect(await notices("u", { kind: "question", q: "work P1" })).toMatchObject({ unread: 27, all: 32, total: 1 });
  expect((await notices("u", { q: "100%" })).total).toBe(0);
  expect((await notices("other")).unread).toBe(1);
});
