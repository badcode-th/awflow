import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { parseUnits } from "../packages/connector/src/units";
import { snapshot } from "../packages/connector/src/snapshot";

const demo = path.join(import.meta.dirname, "../packages/reader/demo/workspace");

test("parses the documented edge block, both dependency styles, legacy names, cycles and unknowns", () => {
  const units = parseUnits([
    "before: ignored",
    "```yaml",
    "units:",
    "  - name: api",
    "    kind: service",
    "    repos: [app, app/api]",
    "    depends_on: [core, unknown]",
    "  - name: core",
    "    depends_on:",
    "      - api",
    "  - name: Legacy.Unit_1",
    "    depends_on: []",
    "ignored: true",
    "```",
    "after: ignored",
  ].join("\n"));
  expect(units).toEqual([
    { name: "api", dependsOn: ["core"] },
    { name: "core", dependsOn: [] },
    { name: "Legacy.Unit_1", dependsOn: [] },
  ]);
});

function workspace(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "awflow-units-"));
  cpSync(demo, dir, { recursive: true });
  return dir;
}

function record(dir: string): string {
  return path.join(dir, "aidlc/spaces/default/intents/261115-offline-sync");
}

function addAudit(dir: string, text: string): void {
  const file = path.join(record(dir), "audit/demo-host-e2a42eddddfa.md");
  writeFileSync(file, `${readFileSync(file, "utf8")}\n---\n\n${text}`);
}

test("reports done only from approval or whole-stage proof", async () => {
  const dir = workspace();
  const root = record(dir);
  mkdirSync(path.join(root, "inception/units-generation"), { recursive: true });
  writeFileSync(path.join(root, "inception/units-generation/unit-of-work-dependency.md"), "```yaml\nunits:\n  - name: u1-api\n    depends_on: []\n  - name: u2-core\n    depends_on: [u1-api]\n```\n");
  mkdirSync(path.join(root, "construction/u1-api/nfr-requirements"), { recursive: true });
  mkdirSync(path.join(root, "construction/u1-api/code-generation"), { recursive: true });
  writeFileSync(path.join(root, "construction/u1-api/nfr-requirements/notes.md"), "notes");
  writeFileSync(path.join(root, "construction/u1-api/code-generation/code.ts"), "code");
  addAudit(dir, "## Plan\n**Timestamp**: 2099-01-01T00:00:00Z\n**Event**: GATE_APPROVED\n**Stage**: code-generation\n**Unit**: u1-api\n**Checkpoint**: Code Generation Plan Approval\n");
  addAudit(dir, "## Unit approval\n**Timestamp**: 2099-01-01T00:00:01Z\n**Event**: GATE_APPROVED\n**Stage**: code-generation\n**Unit**: u2-core\n**Checkpoint**: Construction Unit Approval\n");

  const work = (await snapshot(dir)).works.find((item) => item.dir === "261115-offline-sync")!;
  expect(work.units).toEqual([
    {
      name: "u1-api",
      dependsOn: [],
      stages: [
        { slug: "functional-design", state: "todo" },
        { slug: "nfr-requirements", state: "doing" },
        { slug: "nfr-design", state: "todo" },
        { slug: "infrastructure-design", state: "todo" },
        { slug: "code-generation", state: "doing" },
      ],
      commits: [], uncommitted: [],
    },
    {
      name: "u2-core",
      dependsOn: ["u1-api"],
      stages: [
        { slug: "functional-design", state: "done" },
        { slug: "nfr-requirements", state: "done" },
        { slug: "nfr-design", state: "done" },
        { slug: "infrastructure-design", state: "done" },
        { slug: "code-generation", state: "done" },
      ],
      commits: [], uncommitted: [],
    },
  ]);
});

test("merges trace rows in stage order, extracts titles, and skips bad and legacy JSON", async () => {
  const dir = workspace();
  const root = record(dir);
  const requirements = path.join(root, "inception/requirements-analysis/requirements.md");
  writeFileSync(requirements, "# Requirements\n\n## FR1: Notes stay local\n- US1.1: Export is available\n| FR2 | Conflicts keep both versions |\n");
  mkdirSync(path.join(root, "construction/u1-api/functional-design"), { recursive: true });
  mkdirSync(path.join(root, "construction/u1-api/nfr-requirements"), { recursive: true });
  mkdirSync(path.join(root, "construction/u1-api/code-generation"), { recursive: true });
  writeFileSync(path.join(root, "inception/requirements-analysis/traceability.json"), JSON.stringify({ coverage: [{ id: "FR1", status: "OK", target: "u1-api" }] }));
  writeFileSync(path.join(root, "construction/u1-api/functional-design/traceability.json"), JSON.stringify({ coverage: [{ id: "US1.1", status: "OK", target: "functional-spec.md" }] }));
  writeFileSync(path.join(root, "construction/u1-api/code-generation/traceability.json"), JSON.stringify({ coverage: [{ id: "FR1", status: "OK", target: "code.ts" }, { id: "FR2", status: "Deferred", target: "Operation" }] }));
  writeFileSync(path.join(root, "construction/u1-api/nfr-requirements/traceability.json"), "{ not json");
  mkdirSync(path.join(root, "construction/u1-api/nfr-design"), { recursive: true });
  writeFileSync(path.join(root, "construction/u1-api/nfr-design/traceability.json"), JSON.stringify({ elements: [{ id: "OLD" }], links: [] }));

  const work = (await snapshot(dir)).works.find((item) => item.dir === "261115-offline-sync")!;
  expect(work.trace).toEqual([
    {
      id: "FR1",
      title: "Notes stay local",
      links: [
        { stage: "requirements-analysis", unit: null, status: "OK", target: "u1-api" },
        { stage: "code-generation", unit: "u1-api", status: "OK", target: "code.ts" },
      ],
    },
    {
      id: "US1.1",
      title: "Export is available",
      links: [{ stage: "functional-design", unit: "u1-api", status: "OK", target: "functional-spec.md" }],
    },
    {
      id: "FR2",
      title: "Conflicts keep both versions",
      links: [{ stage: "code-generation", unit: "u1-api", status: "Deferred", target: "Operation" }],
    },
  ]);
});
