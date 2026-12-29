import { createHash } from "node:crypto";
import net from "node:net";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { scanImages, imageBatch } from "../packages/connector/src/images";
import { syncImages } from "../src/server/images";
import { notify } from "../src/server/notifications";
import { sendMailJobs } from "../src/server/mail";
import { sql, tx } from "../src/server/db";

const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const image = (root: string, name: string, bytes = png) => {
  const file = `aidlc/spaces/default/intents/work/construction/functional-design/${name}`;
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), bytes);
  return file;
};

beforeEach(async () => {
  await sql("truncate users, projects cascade");
  await sql("insert into users (id,username,name,password_hash,email) values ('u','u','User','x','user@example.test')");
  await sql("insert into projects (id,name) values ('p','Project')");
});

afterEach(() => vi.unstubAllEnvs());

test("connector images are magic-checked, bounded, symlink-safe, batched, and removed from the server", async () => {
  const root = mkdtempSync(path.join(tmpdir(), "awflow-images-")), good = image(root, "good.png"), bad = image(root, "bad.png", Buffer.from("<svg></svg>"));
  symlinkSync(path.join(root, "outside.png"), path.join(root, "aidlc", "spaces", "default", "intents", "work", "outside.png"));
  const scan = await scanImages(root);
  expect(scan.files.map((x) => x.path)).toEqual([good]);
  expect((await imageBatch(root, scan, [good])).bytes[0].bytes).toBe(png.toString("base64"));
  const first = await syncImages("p", { files: scan.files, skipped: scan.skipped, bytes: [] });
  expect(first.need).toEqual([good]);
  expect((await syncImages("p", { files: scan.files, skipped: scan.skipped, bytes: [{ path: good, sha: scan.files[0].sha, bytes: png.toString("base64") }] })).need).toEqual([]);
  expect((await sql("select path,type,octet_length(bytes)::int as n from project_files"))).toEqual([{ path: good, type: "image/png", n: png.length }]);
  await syncImages("p", { files: [], skipped: 0, bytes: [] });
  expect(await sql("select 1 from project_files")).toEqual([]);
  await expect(syncImages("p", { files: [{ ...scan.files[0], path: bad }], skipped: 0, bytes: [{ path: bad, sha: hash(Buffer.from("<svg></svg>")), bytes: Buffer.from("<svg></svg>").toString("base64") }] })).rejects.toThrow();
});

test("a notice queues one plain-text mail, does not mail a read notice, and skips demo projects", async () => {
  const received: string[] = [];
  const server = net.createServer((socket) => {
    let data = "", inData = false;
    socket.write("220 local.test\r\n");
    socket.on("data", (chunk) => {
      data += chunk.toString();
      for (;;) {
        if (inData) {
          const marker = data.indexOf("\r\n.\r\n");
          if (marker < 0) break;
          received.push(data.slice(0, marker)); data = data.slice(marker + 5); inData = false; socket.write("250 queued\r\n"); continue;
        }
        const end = data.indexOf("\r\n");
        if (end < 0) break;
        const line = data.slice(0, end); data = data.slice(end + 2);
        if (line.startsWith("EHLO") || line.startsWith("HELO")) socket.write("250-local.test\r\n250 OK\r\n");
        else if (line.startsWith("MAIL FROM") || line.startsWith("RCPT TO")) socket.write("250 OK\r\n");
        else if (line === "DATA") { inData = true; socket.write("354 End data\r\n"); }
        else if (line === "QUIT") { socket.write("221 bye\r\n"); socket.end(); }
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", () => resolve()); });
  const port = (server.address() as net.AddressInfo).port;
  vi.stubEnv("AWFLOW_SMTP_URL", `smtp://127.0.0.1:${port}`); vi.stubEnv("AWFLOW_MAIL_FROM", "awflow@example.test"); vi.stubEnv("AWFLOW_URL", "https://awflow.example.test");
  try {
    await tx(async (q) => notify(q, "u", "gate", "notice-1", "Important work", "/gates/g1"));
    expect(await sql("select count(*)::int as n from mail_queue")).toEqual([{ n: 1 }]);
    await sendMailJobs();
    expect(received.join("\n")).toContain("Important work");
    expect(received.join("\n")).toContain("https://awflow.example.test/gates/g1");
    await tx(async (q) => notify(q, "u", "gate", "notice-1", "Important work", "/gates/g1"));
    expect((await sql("select count(*)::int as n from mail_queue"))[0].n).toBe(1);
    await tx(async (q) => { await q("update notifications set read_at=now() where id=(select id from notifications where ref='notice-1')"); await notify(q, "u", "question", "notice-2", "Read first", "/questions/q1"); await q("update notifications set read_at=now() where ref='notice-2'"); });
    await sendMailJobs();
    expect(received.join("\n")).not.toContain("Read first");
    // ผลที่เกิดซ้ำต้องส่งอีเมลใหม่
    for (const n of [1, 2]) { await tx(async (q) => notify(q, "u", "failed", "job", `Result ${n}`, "/works/w")); await sendMailJobs(); }
    expect(received.join("\n")).toContain("Result 1"); expect(received.join("\n")).toContain("Result 2");
    await sql("delete from mail_queue where body like '%Result%'");
    await sql("insert into projects (id,name,demo) values ('demo','Demo',true)");
    expect(await tx(async (q) => notify(q, "u", "gate", "demo-notice", "Demo work", "/account", "demo"))).toBeUndefined();
    expect((await sql("select count(*)::int as n from mail_queue where body like '%Demo work%'"))[0].n).toBe(0);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});
