import { beforeEach, expect, test, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({
  get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined,
  set: (name: string, value: string) => jar.set(name, value),
  delete: (name: string) => jar.delete(name),
})) }));

import { POST as connectorPair } from "@/app/api/connector/pair/route";
import { GET as getProject } from "@/app/api/projects/[id]/route";
import { POST as createCode } from "@/app/api/projects/[id]/pair/route";
import { sha256, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import type { MachineItem, PairCode } from "@/lib/types";

const request = (path: string, body?: unknown) => new Request(`http://localhost${path}`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined);
const ctx = { params: Promise.resolve({ id: "p" }) };
const code = async () => await (await createCode(request("/api/projects/p/pair", { userId: "boss" }), ctx)).json() as PairCode;
const machines = async () => (await (await getProject(request("/api/projects/p"), ctx)).json()).machines as MachineItem[];

beforeEach(async () => {
  jar.clear();
  await sql("truncate users, projects, machines cascade");
  await sql("insert into users (id,username,name,password_hash,is_admin) values ('boss','boss','Boss','x',true)");
  await sql("insert into projects (id,name) values ('p','Project')");
  await sql(`insert into members (project_id,user_id,roles,is_admin) values ('p','boss','["PO"]',true)`);
  await startSession("boss");
});

test("แต่ละคำสั่งจับคู่ได้เครื่องของตัวเอง แม้มีคนเพิ่มพร้อมกัน", async () => {
  const mine = await code(), other = await code();
  expect(await machines()).toEqual([]);
  expect((await connectorPair(request("/api/connector/pair", { code: other.code, name: "Other" }), {})).status).toBe(200);
  expect((await machines()).find((m) => m.id === mine.machineId)).toBeUndefined();
  expect((await connectorPair(request("/api/connector/pair", { code: mine.code, name: "Mine" }), {})).status).toBe(200);
  expect((await machines()).find((m) => m.id === mine.machineId)?.name).toBe("Mine");
});

test("รหัสที่ออกก่อนอัปเดตเว็บยังจับคู่ได้", async () => {
  await sql("insert into pair_codes (code_hash,project_id,created_by,owner_id,expires_at) values ($1,'p','boss','boss',now()+interval '10 minutes')", [sha256("OLD")]);
  expect((await connectorPair(request("/api/connector/pair", { code: "OLD", name: "Old" }), {})).status).toBe(200);
  expect((await machines())[0].name).toBe("Old");
});

test("บอกว่าพบแชตของ agent เฉพาะเครื่องที่แชตอยู่", async () => {
  const { code: c, machineId } = await code();
  await connectorPair(request("/api/connector/pair", { code: c, name: "Mine" }), {});
  await sql("insert into works (id,project_id,machine_id,space,dir,data) values ('w','p',$1,'default','w','{}')", [machineId]);
  expect((await machines())[0].workId).toBeNull();
  await sql("update works set session_machine_id=$1", [machineId]);
  expect((await machines())[0].workId).toBe("w");
});
