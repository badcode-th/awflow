import { execFile, execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { renderPlist, renderUnit } from "../packages/connector/src/background";

// ตัวเชื่อมฉบับที่แจกจริง กับ launchctl ปลอมที่ทำงานเหมือนของจริงเท่าที่ใช้ จึงไม่แตะบริการของเครื่องที่รันเทสต์
const repo = path.join(import.meta.dirname, ".."), base = realpathSync(mkdtempSync(path.join(tmpdir(), "awflow-bg-")));
const bundle = path.join(base, "connector.mjs"), mac = process.platform === "darwin";
let server: Server, url = "", state = { revoked: false, plan: null as string[] | null, code: Buffer.alloc(0), paired: 0 };
let n = 0, home = "", root = "", script = "";

beforeAll(async () => {
  execFileSync(path.join(repo, "node_modules/.bin/esbuild"), ["packages/connector/src/cli.ts", "--bundle", "--platform=node", "--target=node22", "--format=esm", `--outfile=${bundle}`, "--log-level=warning"], { cwd: repo });
  server = createServer((req, res) => {
    const json = (v: unknown, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(v)); };
    req.resume().on("end", () => {
      if (req.url === "/connector.mjs") return res.end(state.code);
      if (req.url === "/api/connector/pair") { state.paired++; return json({ token: `tok-${state.paired}`, project: "Shop" }); }
      if (state.revoked) return json({ error: "no" }, 401);
      if (req.url === "/api/connector/plan") return json({ on: state.plan });
      if (req.url === "/api/connector/context") return json({ repos: [] });
      if (req.url === "/api/connector/templates") return json({ templates: [] });
      return json({ project: "Shop", jobs: [] });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

beforeEach(() => {
  const dir = path.join(base, String(++n));
  home = path.join(dir, "home"); root = path.join(dir, "my project & <shop>"); script = path.join(home, ".awflow/awflow.mjs");
  for (const d of [path.dirname(script), path.join(root, "aidlc"), path.join(dir, "bin")]) mkdirSync(d, { recursive: true });
  copyFileSync(bundle, script);
  state = { revoked: false, plan: null, code: readFileSync(bundle), paired: 0 };
  const put = (name: string, text: string) => { writeFileSync(path.join(dir, "bin", name), text); chmodSync(path.join(dir, "bin", name), 0o755); };
  put("claude", "#!/bin/sh\n");
  put("launchctl", `#!${process.execPath}
const fs=require("fs"),cp=require("child_process"),pid=${JSON.stringify(path.join(dir, "pid"))},[,,cmd,,file]=process.argv;
const alive=()=>{try{process.kill(+fs.readFileSync(pid,"utf8"),0);return true}catch{return false}};
if(cmd==="print")process.exit(fs.existsSync(pid)?0:113);
if(cmd==="bootout"){if(!fs.existsSync(pid))process.exit(3);const p=+fs.readFileSync(pid,"utf8");fs.rmSync(pid);try{process.kill(p,"SIGTERM")}catch{}process.exit(0)}
const j=JSON.parse(cp.execFileSync("/usr/bin/plutil",["-convert","json","-o","-",file]));
const out=fs.openSync(j.StandardOutPath,"a");
const c=cp.spawn(process.execPath,["-e",${JSON.stringify(`const cp=require("child_process"),fs=require("fs"),j=JSON.parse(process.argv[1]),pid=process.argv[2];let c;const go=()=>{c=cp.spawn(j.ProgramArguments[0],j.ProgramArguments.slice(1),{cwd:j.WorkingDirectory,env:{HOME:process.argv[3],...j.EnvironmentVariables},stdio:"inherit"});c.on("exit",(x)=>{if(x&&fs.existsSync(pid))setTimeout(go,200);else process.exit()})};process.on("SIGTERM",()=>c.kill("SIGTERM"));go()`)},JSON.stringify(j),pid,process.env.HOME],{detached:true,stdio:["ignore",out,out]});
fs.writeFileSync(pid,String(c.pid));c.unref();`);
});

const env = () => ({ HOME: home, PATH: `${path.join(home, "../bin")}:${process.env.PATH}`, AWFLOW_LANG: "en", ANTHROPIC_API_KEY: "sk-secret" }) as unknown as NodeJS.ProcessEnv;
const run = (...args: string[]) => new Promise<{ code: number; out: string }>((resolve) => { execFile(process.execPath, [script, ...args], { cwd: root, env: env() }, (e, out, err) => resolve({ code: e ? Number(e.code) : 0, out: out + err })); });
const until = async (fn: () => boolean | Promise<boolean>) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 250)); } throw new Error("timed out"); };
const agents = () => path.join(home, "Library/LaunchAgents");
const plist = () => { const name = execFileSync("ls", [agents()], { encoding: "utf8" }).trim(); return path.join(agents(), name); };
const contact = () => { const dir = path.join(home, ".awflow/run"), name = existsSync(dir) ? execFileSync("ls", [dir], { encoding: "utf8" }).trim().split("\n").find((x) => x.endsWith(".json")) : ""; return name ? JSON.parse(readFileSync(path.join(dir, name), "utf8")) as { pid: number; ok: boolean; problem?: string } : null; };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("service files quote every value and never run a shell", () => {
  const s = { label: "dev.awflow.x", root: "/a b/<&>%\"$X", node: "/n/node", script: "/h/awflow.mjs", args: ["--claude-args=--model sonnet"], env: { PATH: "/a:/b%c" }, log: "/h/x.log" };
  expect(renderPlist(s)).toContain("<string>--dir</string><string>/a b/&lt;&amp;&gt;%\"$X</string><string>--claude-args=--model sonnet</string>");
  const unit = renderUnit(s);
  expect(unit).toContain('ExecStart="/n/node" "/h/awflow.mjs" "start" "--background" "--dir" "/a b/<&>%%\\"$$X" "--claude-args=--model sonnet"');
  expect(unit).toContain('Environment="PATH=/a:/b%%c"');
});

test.runIf(mac)("one command pairs, runs in the background, updates itself on request, and stops", { timeout: 120_000 }, async () => {
  const on = await run("on", "--url", url, "--code", "ABC", "--no-commits");
  expect(on).toMatchObject({ code: 0 }); expect(on.out).toContain("runs in the background and has reached");
  const file = plist(), text = readFileSync(file, "utf8");
  expect(execFileSync("/usr/bin/plutil", ["-lint", file], { encoding: "utf8" })).toContain("OK");
  expect(statSync(file).mode & 0o777).toBe(0o600);
  expect(text).toContain("--no-commits"); expect(text).not.toContain("tok-1"); expect(text).not.toContain("sk-secret");
  expect(readFileSync(path.join(root, ".claude/skills/awflow/SKILL.md"), "utf8")).toMatch(/^---\nname: awflow\n/);
  expect(existsSync(path.join(root, ".agents"))).toBe(false);
  expect((await run("status")).out).toContain("Running in the background. Last contact");

  // เปิดซ้ำไม่สร้างตัวที่สอง และจำตัวเลือกเดิม
  const first = contact()!.pid;
  expect((await run("start")).out).toContain("already runs in the background");
  expect((await run("on")).code).toBe(0);
  expect(contact()!.pid).toBe(first); expect(readFileSync(file, "utf8")).toBe(text);

  expect((await run("update")).out).toContain("Already the newest");
  state.code = Buffer.from("awflow (((");
  expect((await run("update")).code).toBe(1);
  expect(readFileSync(script)).toEqual(readFileSync(bundle));
  state.code = Buffer.concat([readFileSync(bundle), Buffer.from("\n// newer\n")]);
  const sync = await run("sync");
  expect(sync).toMatchObject({ code: 0 }); expect(sync.out).toContain("A newer connector exists"); expect(sync.out).toContain("No stages are set yet");
  expect(existsSync(path.join(root, "awflow-templates"))).toBe(false);
  expect((await run("update")).out).toContain("Updated");
  await until(() => contact()!.pid !== first && contact()!.ok);

  // จับคู่ใหม่ต้องใช้กุญแจใหม่ทันที
  const second = contact()!.pid;
  expect((await run("on", "--url", url, "--code", "DEF")).code).toBe(0);
  expect(contact()!.pid).not.toBe(second); expect(readFileSync(file, "utf8")).toContain("--no-commits");

  const last = contact()!.pid;
  expect((await run("off")).out).toContain("Stopped");
  await until(() => !alive(last));
  expect(existsSync(file)).toBe(false);
  expect(await run("status")).toMatchObject({ code: 1 });
});

test.runIf(mac)("a disconnected machine stops trying, and says so", { timeout: 90_000 }, async () => {
  expect((await run("on", "--url", url, "--code", "ABC")).code).toBe(0);
  const pid = contact()!.pid;
  state.revoked = true;
  await until(() => !alive(pid));
  expect((await run("status")).out).toContain("This machine was disconnected");
  await run("off");
});

test.runIf(mac)("a connector open in a terminal, a missing agent, or someone else's skill file is left alone", { timeout: 90_000 }, async () => {
  await run("pair", "--url", url, "--code", "ABC");
  const open = spawn(process.execPath, [script, "start"], { cwd: root, env: env(), stdio: "ignore" });
  try {
    await until(async () => (await run("status")).out.includes("open terminal"));
    const on = await run("on", "--url", url, "--code", "DEF");
    expect(on.code).toBe(1); expect(on.out).toContain("Ctrl+C"); expect(state.paired).toBe(1);
    expect((await run("start")).code).toBe(1);
  } finally { open.kill("SIGTERM"); }
  await until(() => open.exitCode !== null || open.signalCode !== null);
  mkdirSync(path.join(root, ".claude/skills/awflow"), { recursive: true }); writeFileSync(path.join(root, ".claude/skills/awflow/SKILL.md"), "team skill");
  expect((await run("on")).code).toBe(0);
  expect(readFileSync(path.join(root, ".claude/skills/awflow/SKILL.md"), "utf8")).toBe("team skill");
  await run("off");
});
