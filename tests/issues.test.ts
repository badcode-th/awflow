import { beforeEach, expect, test } from "vitest";
import type { User } from "@/server/auth";
import { json, sql } from "@/server/db";
import { fixResult, intake, listIssues, setAutofix, setIntake, takeFix, triage } from "@/server/issues";

const user = (id: string, is_admin = false): User => ({ id, username: id, name: id, is_admin });
const po = user("po"), boss = user("boss"), viewer = user("viewer"), outsider = user("outsider"), root = user("root", true);
let token = "";

beforeEach(async () => {
  await sql("truncate users, projects, machines cascade");
  for (const u of [po, boss, viewer, outsider, root]) await sql("insert into users (id,username,name,password_hash) values ($1,$1,$1,'x')", [u.id]);
  await sql("insert into projects (id,name) values ('p','P')");
  await sql("insert into members (project_id,user_id,roles,is_admin) values ('p','boss','[]',true),('p','po',$1,false),('p','viewer','[]',false)", [json(["PO"])]);
  token = (await setIntake("p", boss, true)).token!;
});

test("รหัสผิดหรือถูกเปลี่ยนแล้วส่งไม่ได้ และคนที่ไม่ใช่ผู้ดูแลสร้างรหัสไม่ได้", async () => {
  await expect(intake("nope", { title: "x" })).rejects.toMatchObject({ status: 401 });
  await expect(setIntake("p", po, true)).rejects.toMatchObject({ status: 403 });
  await setIntake("p", boss, false);
  await expect(intake(token, { title: "x" })).rejects.toMatchObject({ status: 401 });
});

test("เรื่องซ้ำนับเพิ่ม ปิดแล้วเกิดอีกกลับมารอคัดกรอง", async () => {
  const first = await intake(token, { title: "checkout 500", key: "c500" });
  expect(await intake(token, { title: "อีกข้อความ", key: "c500" })).toMatchObject({ id: first.id, count: 2, status: "new" });
  await triage(first.id, po, "accept");
  await expect(triage(first.id, po, "accept")).rejects.toMatchObject({ status: 409 });
  expect(await intake(token, { title: "checkout 500", key: "c500" })).toMatchObject({ status: "accepted" });
  await triage(first.id, po, "close");
  expect(await intake(token, { title: "checkout 500", key: "c500" })).toMatchObject({ id: first.id, status: "new", count: 4 });
});

test("เห็นและคัดกรองตามสิทธิ์", async () => {
  const { id } = await intake(token, { title: "x" });
  expect((await listIssues(outsider, null)).items).toHaveLength(0);
  expect((await listIssues(viewer, null)).items[0].canTriage).toBe(false);
  expect((await listIssues(root, null)).items[0].canTriage).toBe(false);
  await expect(triage(id, viewer, "accept")).rejects.toMatchObject({ status: 403 });
  await expect(triage(id, root, "accept")).rejects.toMatchObject({ status: 403 });
  await expect(triage(id, outsider, "accept")).rejects.toMatchObject({ status: 404 });
  await expect(triage(id, po, "toString")).rejects.toMatchObject({ status: 400 });
});

test("แก้อัตโนมัติ: ต้องเปิดสวิตช์ ทำทีละงาน เริ่มไม่ได้ก็กลับไปรอคนและไม่ลองซ้ำ", async () => {
  await sql("insert into machines (id,project_id,name,token_hash,owner_id) values ('m','p','Mac','m','po')");
  const m = { id: "m", project_id: "p" };
  const first = await intake(token, { title: "a" });
  await intake(token, { title: "b" });
  expect(await takeFix(m)).toBeNull();
  await expect(setAutofix("p", po, true)).rejects.toMatchObject({ status: 403 });
  await setAutofix("p", boss, true);
  expect((await takeFix(m))?.id).toBe(first.id);
  expect(await takeFix(m)).toBeNull();
  await fixResult(m, first.id, false, "มีไฟล์ค้าง");
  expect((await listIssues(po, null)).items.find((i) => i.id === first.id)).toMatchObject({ status: "new", autoNote: "มีไฟล์ค้าง" });
  expect((await takeFix(m))?.title).toBe("b");
});
