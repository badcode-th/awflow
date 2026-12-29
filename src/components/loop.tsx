import { cn } from "cn";

export interface LoopNode { label: string; sub?: string }

const W = 400, H = 290, CX = 200, CY = 145, RX = 132, RY = 112;
const at = (deg: number) => ({ x: CX + RX * Math.cos((deg * Math.PI) / 180), y: CY + RY * Math.sin((deg * Math.PI) / 180) });
const arc = (a: number, b: number) => { const p = at(a), q = at(b); return `M${p.x} ${p.y}A${RX} ${RY} 0 0 1 ${q.x} ${q.y}`; };

/**
 * วงเดียวใช้ทั้งระดับขั้นและระดับงาน: เดินตามเข็มจากซ้ายผ่านด้านบนไปขวา แล้วย้อนกลับทางด้านล่าง
 * current คือจุดที่อยู่ตอนนี้ เส้นที่เดินผ่านมาแล้วเป็นสีเข้ม
 */
export function Loop({ nodes, current, back, backUsed, urgent, children, label }: {
  nodes: LoopNode[]; current: number; back: string; backUsed?: boolean; urgent?: boolean; children: React.ReactNode; label: string;
}) {
  const deg = (i: number) => (nodes.length === 1 ? 270 : 180 + (180 * i) / (nodes.length - 1));
  const last = deg(nodes.length - 1), home = deg(0) + 360;
  return (
    <figure aria-label={label} className="relative w-full max-w-[460px]" style={{ aspectRatio: `${W} / ${H}` }}>
      <svg aria-hidden viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full" fill="none" strokeWidth="2">
        {nodes.slice(1).map((n, i) => <Arc key={n.label} from={deg(i)} to={deg(i + 1)} color={i < current ? "var(--foreground)" : "#a1a1aa"} />)}
        <Arc from={last} to={home} color={backUsed ? "#c77700" : "#a1a1aa"} dashed />
      </svg>
      <ol>{nodes.map((n, i) => {
        const p = at(deg(i)), here = i === current;
        return (
          <li key={n.label} aria-current={here ? "step" : undefined} style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
            className={cn("absolute -translate-x-1/2 -translate-y-1/2 rounded-sm border bg-background px-2 py-1 text-center text-[15px] leading-tight whitespace-nowrap",
              i < current && "border-foreground", i > current && "text-muted-foreground", here && (urgent ? "border-wait bg-wait-bg font-semibold text-wait" : "border-foreground bg-foreground font-semibold text-background"))}>
            {n.label}{n.sub && <span className="block text-sm font-normal">{n.sub}</span>}
          </li>
        );
      })}</ol>
      <div className="absolute top-1/2 left-1/2 w-[42%] -translate-x-1/2 -translate-y-[45%] text-center">{children}</div>
      <p className={cn("absolute left-1/2 -translate-x-1/2 -translate-y-1/2 bg-background px-2 text-center text-[15px] whitespace-nowrap", backUsed ? "font-medium text-wait" : "text-muted-foreground")} style={{ top: `${((CY + RY) / H) * 100}%` }}>{back}</p>
    </figure>
  );
}

/** หัวลูกศรอยู่กลางเส้น เพราะปลายเส้นถูกป้ายชื่อบัง เส้นย้อนกลับมีข้อความตรงกลางจึงใส่สองข้าง */
function Arc({ from, to, color, dashed }: { from: number; to: number; color: string; dashed?: boolean }) {
  const heads = dashed ? [from + (to - from) * 0.24, from + (to - from) * 0.78] : [(from + to) / 2];
  return (
    <g>
      <path d={arc(from, to)} stroke={color} strokeDasharray={dashed ? "5 5" : undefined} />
      {heads.map((d) => {
        const p = at(d), r = (d * Math.PI) / 180, turn = (Math.atan2(RY * Math.cos(r), -RX * Math.sin(r)) * 180) / Math.PI;
        return <path key={d} d="M-5 -5.5L6 0L-5 5.5Z" fill={color} transform={`translate(${p.x} ${p.y}) rotate(${turn})`} />;
      })}
    </g>
  );
}
