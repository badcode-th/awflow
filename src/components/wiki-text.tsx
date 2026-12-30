"use client";
import Link from "next/link";
import { memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { findImage } from "@/lib/files";
import { headings, isDocName, resolveCode, resolveLink } from "@/lib/wiki";

interface MdNode { type: string; value?: string; url?: string; children?: MdNode[]; data?: Record<string, unknown>; position?: { start: { line: number } } }

/** [[ลิงก์]] ในข้อความ และชื่อไฟล์ .md ในโค้ดแทรก กลายเป็นลิงก์ถ้ามีหน้านั้นจริง */
function wikiLinks(options: { from: string; paths: string[]; link: (path: string, hash: string | null) => string; ids: Map<number, string> }) {
  const to = (target: string) => { const r = resolveLink(target, options.from, options.paths); return r && options.link(r.path, r.hash); };
  const split = (value: string): MdNode[] => {
    const out: MdNode[] = []; let at = 0;
    for (;;) {
      const a = value.indexOf("[[", at), b = a < 0 ? -1 : value.indexOf("]]", a + 2);
      if (b < 0) break;
      const raw = value.slice(a + 2, b), bar = raw.indexOf("|"), url = to(`[[${raw}]]`), label = (bar < 0 ? raw : raw.slice(bar + 1)).trim() || raw;
      if (a > at) out.push({ type: "text", value: value.slice(at, a) });
      out.push(url ? { type: "link", url, children: [{ type: "text", value: label }] } : { type: "emphasis", data: { hProperties: { className: "missing" } }, children: [{ type: "text", value: label }] });
      at = b + 2;
    }
    if (at < value.length) out.push({ type: "text", value: value.slice(at) });
    return out;
  };
  const walk = (node: MdNode, inLink: boolean) => {
    if (!node.children) return;
    node.children = node.children.flatMap((c) => {
      if (c.type === "html" && /^<!--[^]*-->\s*$/.test(c.value ?? "")) return [];
      if (!inLink && c.type === "text" && c.value?.includes("[[")) return split(c.value);
      if (!inLink && c.type === "inlineCode" && c.value && isDocName(c.value)) { const r = resolveCode(c.value, options.from, options.paths); return r ? [{ type: "link", url: options.link(r.path, r.hash), children: [c] }] : [c]; }
      if (c.type === "link" && c.url && !c.url.startsWith("#")) { const url = to(c.url); if (url) c.url = url; }
      if (c.type === "heading") { const id = options.ids.get(c.position?.start.line ?? 0); if (id) c.data = { hProperties: { id: `h-${id}`, className: "scroll-mt-4" } }; }
      walk(c, inLink || c.type === "link");
      return [c];
    });
  };
  return () => (tree: MdNode) => walk(tree, false);
}

/** ไม่แปลง HTML ดิบ และโหลดเฉพาะรูปในโปรเจกต์ เอกสารจึงแทรกสคริปต์หรือเรียกเว็บอื่นไม่ได้ */
export const WikiText = memo(function WikiText({ text, from, paths, link, images, imageUrl }: { text: string; from: string; paths: string[]; images: string[]; imageUrl: (path: string) => string; link: (path: string, hash: string | null) => string }) {
  return <div className="doc"><Markdown remarkPlugins={[remarkGfm, wikiLinks({ from, paths, link, ids: new Map(headings(text).map((h) => [h.line, h.id])) })]} components={{
    // ภาพนอกโปรเจกต์แสดงแค่ชื่อ จะได้ไม่เรียกเว็บอื่น
    img: ({ src, alt }) => { const path = typeof src === "string" ? findImage(src, from, images) : null; return path ? <img src={imageUrl(path)} alt={alt ?? ""} loading="lazy" className="my-2 max-w-full border" /> : <span className="missing">{alt}</span>; },
    a: ({ href = "", children }) => /^\/(docs|works)\//.test(href) ? <Link href={href}>{children}</Link> : href.startsWith("#") ? <a href={href}>{children}</a> : !/^(https?:|mailto:)/i.test(href) ? <span className="missing">{children}</span> : <a href={href} target="_blank" rel="noreferrer">{children}</a>,
  }}>{text}</Markdown></div>;
});
