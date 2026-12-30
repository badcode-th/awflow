import type { RootFs, AuditEvent, IntentDetail } from "../../reader/src/index";
import type { SnapshotTrace, SnapshotUnit } from "./protocol";
import { redact } from "./redact";

export const CONSTRUCTION_STAGES = ["functional-design", "nfr-requirements", "nfr-design", "infrastructure-design", "code-generation"] as const;
const MAX_UNITS = 200;
const MAX_TRACE_IDS = 2000;
const MAX_RECORD = 512 * 1024;

interface ParsedUnit { name: string; dependsOn: string[] }

const value = (raw: string) => {
  const text = raw.trim().replace(/\s+#.*$/, "");
  return text.replace(/^(?:['"])(.*)(?:['"])$/, "$1").trim();
};

function inlineList(raw: string): string[] {
  const text = raw.trim();
  if (!text.startsWith("[") || !text.endsWith("]")) return text ? [value(text)] : [];
  return text.slice(1, -1).split(",").map(value).filter(Boolean);
}

/** Parse only the machine-readable yaml edge block, not prose or frontmatter. */
export function parseUnits(text: string): ParsedUnit[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let block: string[] | null = null;
  for (let open = lines.findIndex((line) => /^\s*```(?:yaml|yml)\s*$/i.test(line)); open >= 0; ) {
    const close = lines.findIndex((line, i) => i > open && /^\s*```\s*$/.test(line));
    if (close < 0) break;
    const candidate = lines.slice(open + 1, close);
    if (candidate.some((line) => /^\s*units\s*:\s*(?:#.*)?$/.test(line))) {
      block = candidate;
      break;
    }
    open = lines.findIndex((line, i) => i > close && /^\s*```(?:yaml|yml)\s*$/i.test(line));
  }
  if (!block) return [];
  const start = block.findIndex((line) => /^\s*units\s*:\s*(?:#.*)?$/.test(line));

  const parsed: Array<{ name: string; dependsOn: string[] }> = [];
  let current: { name: string; dependsOn: string[] } | null = null;
  let dependencyList = false;
  const finish = () => {
    if (current && current.name && !parsed.some((unit) => unit.name === current!.name)) parsed.push(current);
    current = null;
    dependencyList = false;
  };

  for (const line of block.slice(start + 1)) {
    const unit = /^\s*-\s+name\s*:\s*(.*?)\s*$/.exec(line);
    if (unit) {
      if (parsed.length >= MAX_UNITS) break;
      finish();
      current = { name: value(unit[1]), dependsOn: [] };
      continue;
    }
    if (!current) continue;
    const dependencies = /^\s*depends_on\s*:\s*(.*?)\s*$/.exec(line);
    if (dependencies) {
      const raw = dependencies[1].trim();
      current.dependsOn.push(...inlineList(raw));
      dependencyList = !raw;
      continue;
    }
    if (dependencyList) {
      const item = /^\s*-\s+(.+?)\s*$/.exec(line);
      if (item) {
        current.dependsOn.push(value(item[1]));
        continue;
      }
      if (line.trim() && !/^\s*#/.test(line)) dependencyList = false;
    }
  }
  finish();

  const names = new Set(parsed.map((unit) => unit.name));
  const graph = new Map(parsed.map((unit) => [unit.name, [] as string[]]));
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (graph.get(from) ?? []).some((next) => reaches(next, target, seen));
  };
  for (const unit of parsed) {
    for (const dependency of unit.dependsOn) {
      if (!names.has(dependency) || dependency === unit.name || reaches(dependency, unit.name)) continue;
      const deps = graph.get(unit.name)!;
      if (!deps.includes(dependency)) deps.push(dependency);
    }
  }
  return parsed.map((unit) => ({ name: unit.name, dependsOn: graph.get(unit.name)! }));
}

const recordPath = (d: IntentDetail) => `aidlc/spaces/${d.space}/intents/${d.dirName}`;
const field = (e: AuditEvent, key: string) => e.fields.find(([name]) => name === key)?.[1] ?? null;

function constructionPlan(d: IntentDetail, order: readonly string[]): Set<string> {
  return new Set(
    d.phases.flatMap((phase) => phase.stages).filter((stage) => stage.inPlan && order.includes(stage.slug)).map((stage) => stage.slug),
  );
}

function hasFiles(d: IntentDetail, unit: string, stage: string): boolean {
  return d.artifacts.some((artifact) => {
    const parts = artifact.path.replace(/\\/g, "/").split("/");
    const construction = parts.lastIndexOf("construction");
    return construction >= 0 && parts[construction + 1] === unit && parts[construction + 2] === stage;
  });
}

/** ขั้นของ Unit ที่คนรับแล้ว ผลล่าสุดชนะ และการอนุมัติ Unit รวมทุกขั้นก่อนหน้าของ Unit นั้น */
function approvedStages(d: IntentDetail, unit: string, order: readonly string[]): Set<string> {
  const done = new Set<string>();
  const upTo = (stage: string) => order.slice(0, order.indexOf(stage) + 1);
  for (const e of d.events) {
    if (e.withdrawn || !e.stage || field(e, "Unit") !== unit || (e.type !== "GATE_APPROVED" && e.type !== "GATE_REJECTED")) continue;
    const checkpoint = field(e, "Checkpoint");
    // อนุมัติแผนเขียนโค้ดไม่ได้แปลว่าโค้ดเสร็จ
    if (checkpoint && /plan/i.test(checkpoint)) continue;
    for (const stage of checkpoint ? upTo(e.stage) : [e.stage]) if (e.type === "GATE_APPROVED") done.add(stage); else done.delete(stage);
  }
  for (const s of d.phases.flatMap((p) => p.stages)) if (s.state === "completed") done.add(s.slug);
  return done;
}

async function dependencyFile(fs: RootFs, d: IntentDetail): Promise<string | null> {
  const file = `${recordPath(d)}/inception/units-generation/unit-of-work-dependency.md`;
  if (!(await fs.stat(file))) return null;
  try {
    const read = await fs.readText(file, MAX_RECORD);
    return read.truncated ? "" : read.text;
  } catch {
    return "";
  }
}

async function fallbackUnits(fs: RootFs, d: IntentDetail, order: readonly string[]): Promise<ParsedUnit[]> {
  const root = `${recordPath(d)}/construction`;
  const out: ParsedUnit[] = [];
  for (const entry of (await fs.list(root)).filter((item) => item.isDir).sort((a, b) => a.name.localeCompare(b.name))) {
    const stages = await fs.list(`${root}/${entry.name}`);
    if (stages.some((stage) => stage.isDir && order.includes(stage.name))) out.push({ name: entry.name, dependsOn: [] });
    if (out.length >= MAX_UNITS) break;
  }
  return out;
}

/** perUnit คือขั้นในโปรเจกต์ที่ทำแยกแต่ละ Unit ขั้นที่ทีมเพิ่มเองทำต่อจากขั้นมาตรฐาน */
export async function buildUnits(fs: RootFs, d: IntentDetail, perUnit: string[] = []): Promise<SnapshotUnit[]> {
  const order: string[] = [...new Set<string>([...CONSTRUCTION_STAGES, ...perUnit])];
  const dependency = await dependencyFile(fs, d);
  const units = dependency === null ? await fallbackUnits(fs, d, order) : parseUnits(dependency);
  const planned = constructionPlan(d, order);
  return units.map((unit) => {
    const done = approvedStages(d, unit.name, order);
    return {
      name: redact(unit.name), dependsOn: unit.dependsOn.map(redact),
      stages: order.filter((stage) => planned.has(stage)).map((stage) => ({ slug: stage, state: done.has(stage) ? "done" : hasFiles(d, unit.name, stage) ? "doing" : "todo" })),
      commits: [], uncommitted: [],
    };
  });
}

function stageFromPath(file: string, fallback: string | null, stages: Set<string>): { stage: string; unit: string | null } {
  const parts = file.replace(/\\/g, "/").split("/");
  const construction = parts.lastIndexOf("construction");
  if (construction >= 0) {
    if (stages.has(parts[construction + 1])) return { stage: parts[construction + 1], unit: null };
    if (stages.has(parts[construction + 2])) return { stage: parts[construction + 2], unit: parts[construction + 1] ?? null };
  }
  const inception = parts.lastIndexOf("inception");
  if (inception >= 0 && parts[inception + 1]) return { stage: parts[inception + 1], unit: null };
  return { stage: fallback ?? "unknown", unit: null };
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const plainCell = (s: string) => s.trim().replace(/^(?:\*\*|__|`)(.*?)(?:\*\*|__|`)$/g, "$1").trim();

function titleForLine(line: string, id: string): string | null {
  const trimmed = line.trim();
  if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
    const cells = trimmed.split("|").slice(1, -1).map(plainCell);
    const index = cells.findIndex((cell) => cell === id);
    if (index >= 0) return cells.slice(index + 1).find((cell) => cell && !/^[-: ]+$/.test(cell)) ?? null;
  }
  let body = trimmed.replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/, "");
  const match = new RegExp("^(?:\\*\\*|__|`)?" + escaped(id) + "(?:\\*\\*|__|`)?(?=$|[\\s:.)|\\-–—])").exec(body);
  if (!match) return null;
  body = body.slice(match[0].length).replace(/^\s*[:.)|\-–—]\s*/, "").trim();
  return body || null;
}

async function requirementTitles(fs: RootFs, d: IntentDetail): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const files = d.artifacts.filter((artifact) => artifact.name === "requirements.md" || artifact.name === "stories.md").sort((a, b) => a.path.localeCompare(b.path));
  for (const file of files) {
    try {
      const read = await fs.readText(file.path, MAX_RECORD);
      if (read.truncated) continue;
      for (const line of read.text.replace(/\r\n?/g, "\n").split("\n")) {
        for (const [id] of line.matchAll(/\b[A-Z][A-Z0-9]*(?:[._-]?\d+)+\b/g)) {
          const title = out.has(id) ? null : titleForLine(line, id);
          if (title) out.set(id, redact(title).replace(/\s+/g, " ").slice(0, 200));
        }
      }
    } catch {
      // A changing or unreadable requirement file has no title in this snapshot.
    }
  }
  return out;
}

export async function buildTrace(fs: RootFs, d: IntentDetail): Promise<SnapshotTrace[]> {
  const stageSet = new Set(d.phases.flatMap((phase) => phase.stages).map((stage) => stage.slug));
  const order = new Map(d.phases.flatMap((phase) => phase.stages).map((stage, index) => [stage.slug, index]));
  const files = d.artifacts.filter((artifact) => artifact.name === "traceability.json").map((artifact) => ({
    artifact,
    location: stageFromPath(artifact.path, artifact.stage, stageSet),
  })).sort((a, b) => (order.get(a.location.stage) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.location.stage) ?? Number.MAX_SAFE_INTEGER) || a.artifact.path.localeCompare(b.artifact.path));
  const titles = await requirementTitles(fs, d);
  const merged = new Map<string, SnapshotTrace>();
  for (const { artifact, location } of files) {
    if (merged.size >= MAX_TRACE_IDS) break;
    let raw: unknown;
    try {
      const read = await fs.readText(artifact.path, MAX_RECORD);
      if (read.truncated) continue;
      raw = JSON.parse(read.text) as unknown;
    } catch {
      continue;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || "elements" in raw || "links" in raw) continue;
    const coverage = (raw as { coverage?: unknown }).coverage;
    if (!Array.isArray(coverage)) continue;
    for (const row of coverage) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const id = (row as { id?: unknown }).id;
      if (typeof id !== "string" || !id.trim()) continue;
      const status = (row as { status?: unknown }).status;
      const target = (row as { target?: unknown }).target;
      if (typeof status !== "string") continue;
      let trace = merged.get(id);
      if (!trace) {
        if (merged.size >= MAX_TRACE_IDS) break;
        trace = { id, title: titles.get(id) ?? null, links: [] };
        merged.set(id, trace);
      }
      trace.links.push({ stage: location.stage, unit: location.unit, status, target: typeof target === "string" ? redact(target) : null });
    }
  }
  return [...merged.values()];
}
