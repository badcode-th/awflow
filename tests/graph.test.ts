import { expect, test } from "vitest";
import { findImage } from "@/lib/files";
import { layout } from "@/lib/graph";

test("graph layout stays in the frame, repeats itself, and copes with the largest size", () => {
  const ids = Array.from({ length: 300 }, (_, i) => `d${i}`), links = ids.slice(1).map((id, i): [string, string] => [ids[Math.floor(i / 3)], id]);
  const started = Date.now(), a = layout(ids, [...links, ["d1", "d1"], ["d1", "missing"]]);
  expect(Date.now() - started).toBeLessThan(3000);
  expect(a.size).toBe(300);
  for (const p of a.values()) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1000); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(700); }
  expect([...layout(ids, links)]).toEqual([...layout(ids, links)]);
  expect(layout([], []).size).toBe(0);
  expect(layout(["one"], []).get("one")).toEqual({ x: 500, y: 350 });
});
test("documents only show images that are in the project", () => {
  const images = ["aidlc/w/mock/a b.png", "aidlc/x.png"];
  expect(findImage("../mock/a%20b.png", "aidlc/w/docs/page.md", images)).toBe("aidlc/w/mock/a b.png");
  expect(findImage("/aidlc/x.png#v1", "aidlc/w/docs/page.md", images)).toBe("aidlc/x.png");
  for (const bad of ["https://evil.test/x.png", "//evil.test/x.png", "data:image/png;base64,AA", "../../../../etc/x.png", "%E0%A4%A", "missing.png"]) expect(findImage(bad, "aidlc/w/docs/page.md", images)).toBeNull();
});
