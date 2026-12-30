import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { resumeWithMessage, sessionBusy } from "../packages/connector/src/agent";
import { findChat, said } from "../packages/connector/src/chats";

afterEach(() => vi.unstubAllEnvs());
const id = "sess_2aa70000-0000-4000-8000-000000000000";

test("หาแชต ZCode อ่านข้อความ และรู้ว่ายังทำงานอยู่ไหม", async () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "zc-")), "db.sqlite"), db = new DatabaseSync(file);
  db.exec("create table session (id text, time_updated integer); create table message (id text, data text); create table part (message_id text, session_id text, time_created integer, data text)");
  db.prepare("insert into session values (?, ?)").run(id, Date.now() - 60_000);
  db.prepare("insert into message values ('m', ?)").run(JSON.stringify({ role: "assistant" }));
  db.prepare("insert into part values ('m', ?, 1, ?)").run(id, JSON.stringify({ type: "text", text: "done" }));
  db.close();
  vi.stubEnv("AWFLOW_ZCODE_DB", file);
  expect((await findChat(id))?.agent).toBe("zcode");
  expect(await findChat("sess_00000000-0000-4000-8000-000000000000")).toBeNull();
  expect(await said(id)).toEqual([{ role: "assistant", at: 1, text: "done" }]);
  expect(await sessionBusy(id)).toBe(false);
  expect(await sessionBusy(id, 120_000)).toBe(true);
});

test.skipIf(process.platform === "win32")("ส่งเข้าแชต ZCode ด้วยโหมด edit เสมอ ไม่ใช่ yolo", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "zc-")), command = path.join(dir, "zcode");
  writeFileSync(command, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/argv"\necho '{"response":"ok"}'\n`);
  chmodSync(command, 0o755);
  expect(await resumeWithMessage(dir, id, "--mode yolo", { agent: "zcode", command, args: [], timeoutMs: 10_000 })).toEqual({ ok: true, text: "ok" });
  const argv = readFileSync(path.join(dir, "argv"), "utf8").trim().split("\n");
  expect(argv.slice(-4)).toEqual(["--prompt", " --mode yolo", "--mode", "edit"]);
});
