import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { resumeWithMessage, sessionBusy } from "../packages/connector/src/agent";
import { findChat, said } from "../packages/connector/src/chats";

afterEach(() => vi.unstubAllEnvs());
const id = "20261230_225500_d7483e";

test("หาแชต Hermes อ่านข้อความ และไม่นับข้อความที่โปรแกรมใส่เอง", async () => {
  const home = mkdtempSync(path.join(tmpdir(), "hm-")), db = new DatabaseSync(path.join(home, "state.db"));
  db.exec("create table sessions (id text, started_at real, ended_at real); create table messages (id integer primary key, session_id text, role text, content text, timestamp real)");
  const now = Date.now() / 1000 - 60;
  db.prepare("insert into sessions values (?, ?, null)").run(id, now);
  const add = db.prepare("insert into messages (session_id, role, content, timestamp) values (?, ?, ?, ?)");
  add.run(id, "user", "[IMPORTANT: Background process x completed]", now);
  add.run(id, "assistant", "done", now);
  db.close();
  vi.stubEnv("HERMES_HOME", home);
  expect((await findChat(id))?.agent).toBe("hermes");
  expect((await said(id)).map((x) => x.text)).toEqual(["done"]);
  expect(await sessionBusy(id)).toBe(false);
  expect(await sessionBusy(id, 120_000)).toBe(true);
});

test.skipIf(process.platform === "win32")("ส่งเข้าแชต Hermes โดยไม่ข้ามการขออนุญาต", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "hm-")), command = path.join(dir, "hermes");
  writeFileSync(command, `#!/bin/sh\nprintf '%s\\n' "$@" "yolo=$HERMES_YOLO_MODE" > "${dir}/argv"\necho ok\n`);
  chmodSync(command, 0o755);
  vi.stubEnv("HERMES_YOLO_MODE", "1");
  expect(await resumeWithMessage(dir, id, "--yolo", { agent: "hermes", command, args: [], timeoutMs: 10_000 })).toEqual({ ok: true, text: "ok" });
  expect(readFileSync(path.join(dir, "argv"), "utf8").trim().split("\n")).toEqual(["chat", "-Q", "--resume", id, "--query=--yolo", "yolo="]);
});
