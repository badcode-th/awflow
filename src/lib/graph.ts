/** จัดตำแหน่งจุดในกรอบ 1000x700 ผลเหมือนเดิมทุกครั้งเมื่อข้อมูลเหมือนเดิม */
export function layout(ids: string[], links: [string, string][], width = 1000, height = 700): Map<string, { x: number; y: number }> {
  const n = ids.length, at = new Map(ids.map((id, i) => [id, i])), out = new Map<string, { x: number; y: number }>();
  if (!n) return out;
  // เริ่มจากเกลียว แล้วให้จุดผลักกันและเส้นดึงเข้าหากัน
  const x = ids.map((_, i) => Math.cos(i * 2.4) * Math.sqrt(i + 1)), y = ids.map((_, i) => Math.sin(i * 2.4) * Math.sqrt(i + 1));
  const pairs = links.map(([a, b]) => [at.get(a), at.get(b)] as const).filter((p): p is readonly [number, number] => p[0] !== undefined && p[1] !== undefined && p[0] !== p[1]);
  const steps = n > 150 ? 120 : 250;
  for (let s = 0; s < steps; s++) {
    const dx = new Float64Array(n), dy = new Float64Array(n), heat = 1.2 * (1 - s / steps) + 0.02;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = x[i] - x[j], b = y[i] - y[j], d2 = Math.max(a * a + b * b, 0.01), f = 1.6 / d2;
      dx[i] += a * f; dy[i] += b * f; dx[j] -= a * f; dy[j] -= b * f;
    }
    for (const [i, j] of pairs) { const a = x[i] - x[j], b = y[i] - y[j], f = Math.hypot(a, b) * 0.12; dx[i] -= a * f; dy[i] -= b * f; dx[j] += a * f; dy[j] += b * f; }
    for (let i = 0; i < n; i++) { dx[i] -= x[i] * 0.03; dy[i] -= y[i] * 0.03; const d = Math.hypot(dx[i], dy[i]) || 1, m = Math.min(d, heat) / d; x[i] += dx[i] * m; y[i] += dy[i] * m; }
  }
  const x0 = Math.min(...x), y0 = Math.min(...y), w = Math.max(...x) - x0 || 1, h = Math.max(...y) - y0 || 1, padX = 110, padY = 45;
  ids.forEach((id, i) => out.set(id, { x: n === 1 ? width / 2 : padX + ((x[i] - x0) / w) * (width - 2 * padX), y: n === 1 ? height / 2 : padY + ((y[i] - y0) / h) * (height - 2 * padY) }));
  return out;
}
