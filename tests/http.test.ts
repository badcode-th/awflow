import { expect, test } from "vitest";
import { NextRequest } from "next/server";
import { body } from "@/server/http";
import { proxy } from "@/proxy";

const post = (b: BodyInit, headers: Record<string, string> = {}) => new Request("http://x/api", { method: "POST", body: b, headers: { "content-type": "application/json", ...headers }, duplex: "half" } as RequestInit);

test("a request body is read only up to its limit, whatever length it claims", async () => {
  expect(await body(post('{"ชื่อ":"ก"}'))).toEqual({ ชื่อ: "ก" });
  await expect(body(post("{"))).rejects.toMatchObject({ status: 400 });
  await expect(body(post("{}", { "content-length": "9999999" }))).rejects.toMatchObject({ status: 413 });
  let sent = 0;
  const endless = new ReadableStream<Uint8Array>({ pull(c) { sent++; c.enqueue(new Uint8Array(256 * 1024).fill(32)); } });
  await expect(body(post(endless))).rejects.toMatchObject({ status: 413 });
  expect(sent).toBeLessThan(10);
});

test("pages carry a policy with a new nonce each time and cannot be framed", () => {
  const csp = () => proxy(new NextRequest("http://x/")).headers.get("content-security-policy")!;
  expect(csp()).toContain("frame-ancestors 'none'");
  expect(csp()).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic';/);
  expect(csp()).not.toBe(csp());
});
