export const fileUrl = (project: string, path: string) => `/api/projects/${project}/files?${new URLSearchParams({ path })}`;

/** หาไฟล์ภาพที่เอกสารอ้างถึง รับเฉพาะภาพที่อยู่ในโปรเจกต์ ไม่โหลดจากเว็บอื่น */
export function findImage(src: string, from: string, images: string[]): string | null {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(src)) return null;
  let raw: string;
  try { raw = decodeURIComponent(src.split(/[?#]/)[0]); } catch { return null; }
  const parts = raw.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const x of raw.split("/")) { if (x === "..") { if (!parts.length) return null; parts.pop(); } else if (x && x !== ".") parts.push(x); }
  const path = parts.join("/");
  return images.includes(path) ? path : null;
}
