import "server-only";
import { authenticateApiToken, type ApiTokenAccess } from "./api-tokens";
import { sql } from "./db";

export class V1Error extends Error { constructor(readonly status: number, readonly code: string, message: string) { super(message); } }
const error = (e: V1Error) => Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
const iso = (value: Date | string | null | undefined) => value ? new Date(value).toISOString() : null;

export const methodNotAllowed = (...args: unknown[]) => { void args; return error(new V1Error(405, "method_not_allowed", "Only GET is allowed")); };

export async function v1(req: Request, fn: (access: ApiTokenAccess, url: URL) => Promise<unknown>) {
  try {
    const auth = await authenticateApiToken(req);
    if (auth.status === "invalid") throw new V1Error(401, "unauthorized", "A valid API token is required");
    if (auth.status === "limited") {
      const response = error(new V1Error(429, "rate_limited", "Too many requests"));
      response.headers.set("Retry-After", String(auth.retryAfter ?? 60));
      return response;
    }
    return Response.json(await fn(auth.access!, new URL(req.url)));
  } catch (e) {
    if (e instanceof V1Error) return error(e);
    console.error(e instanceof Error ? e.message : "v1 request failed");
    return error(new V1Error(500, "internal_error", "Something went wrong"));
  }
}

const limitOf = (url: URL) => {
  const value = url.searchParams.get("limit");
  const limit = value === null ? 50 : Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new V1Error(400, "invalid_parameter", "limit must be an integer from 1 to 200");
  return limit;
};
const cursorOf = (url: URL) => {
  const value = url.searchParams.get("cursor");
  if (!value) return null;
  try {
    const decoded = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (!decoded || typeof decoded.id !== "string" || !decoded.id) throw new Error();
    return decoded.id;
  } catch { throw new V1Error(400, "invalid_cursor", "The cursor is invalid"); }
};
const cursor = (id: string | undefined) => id ? Buffer.from(JSON.stringify({ id })).toString("base64url") : null;

async function visibleProject(access: ApiTokenAccess, projectId: string) {
  if (access.projectIds !== null && !access.projectIds.includes(projectId)) throw new V1Error(404, "not_found", "Not found");
  const [project] = await sql<{ id: string }>("select id from projects where id=$1 and not demo", [projectId]);
  if (!project) throw new V1Error(404, "not_found", "Not found");
  return project.id;
}
const stateOf = (value: string | null) => {
  if (value !== null && value !== "open" && value !== "closed") throw new V1Error(400, "invalid_parameter", "state must be open or closed");
  return value;
};

/** ประกอบเงื่อนไขที่เดียว เลขพารามิเตอร์จึงไม่มีทางคลาดกัน */
async function list<T extends { id: string }>(access: ApiTokenAccess, url: URL, select: string, id: string, closed: string | null) {
  const limit = limitOf(url), after = cursorOf(url), project = url.searchParams.get("project"), state = closed ? stateOf(url.searchParams.get("state")) : null;
  const params: unknown[] = [], where = ["not p.demo"], add = (value: unknown) => `$${params.push(value)}`;
  if (project) where.push(`p.id=${add(await visibleProject(access, project))}`);
  else if (access.projectIds !== null) where.push(`p.id=any(${add(access.projectIds)}::text[])`);
  if (state) where.push(`${closed} is ${state === "open" ? "" : "not "}null`);
  if (after) where.push(`${id}>${add(after)}`);
  const rows = await sql<T>(`${select} where ${where.join(" and ")} order by ${id} limit ${add(limit + 1)}`, params);
  return { rows: rows.slice(0, limit), next: rows.length > limit ? cursor(rows[limit - 1].id) : null };
}

export async function projects(access: ApiTokenAccess, url: URL) {
  const { rows, next } = await list<{ id: string; name: string; created_at: string }>(access, url, "select p.id,p.name,p.created_at::text as created_at from projects p", "p.id", null);
  return { data: rows.map((r) => ({ ...r, created_at: iso(r.created_at)! })), next };
}

export async function works(access: ApiTokenAccess, url: URL) {
  const { rows, next } = await list<{ id: string; project_id: string; label: string | null; lifecycle: string | null; completed: number | null; planned: number | null; stage: string | null; last_activity: string | null; owner: string | null; responsible: string | null; updated_at: string }>(access, url,
    `select w.id,w.project_id,w.data->>'label' as label,w.data->>'lifecycle' as lifecycle,(w.data->>'completed')::int as completed,(w.data->>'planned')::int as planned,
      w.data->'currentStage'->>'slug' as stage,w.last_activity::text as last_activity,w.data->>'owner' as owner,u.name as responsible,w.updated_at::text as updated_at
      from works w join projects p on p.id=w.project_id left join users u on u.id=w.responsible_id`, "w.id", null);
  return { data: rows.map((r) => ({ ...r, last_activity: iso(r.last_activity), updated_at: iso(r.updated_at)! })), next };
}

export async function approvals(access: ApiTokenAccess, url: URL) {
  const { rows, next } = await list<{ id: string; work_id: string; project_id: string; stage: string; kind: string; unit: string | null; state: string; outcome: string | null; opened_at: string; closed_at: string | null; version: number; requirements: string[][]; decision_count: number }>(access, url,
    `select g.id,g.work_id,w.project_id,g.stage,g.kind,g.unit,case when g.closed_at is null then 'open' else 'closed' end as state,g.outcome,
      g.opened_at::text as opened_at,g.closed_at::text as closed_at,g.version,g.requirements,(select count(*)::int from decisions d where d.gate_id=g.id and d.voided_at is null) as decision_count
      from gates g join works w on w.id=g.work_id join projects p on p.id=w.project_id`, "g.id", "g.closed_at");
  return { data: rows.map((r) => ({ ...r, opened_at: iso(r.opened_at)!, closed_at: iso(r.closed_at) })), next };
}

/** ไม่ส่งตัวคำถาม เพราะอาจมีเนื้อหาจากเอกสาร */
export async function questions(access: ApiTokenAccess, url: URL) {
  const { rows, next } = await list<{ id: string; work_id: string; project_id: string; type: string; stage: string | null; unit: string | null; state: string; asked_at: string; closed_at: string | null; outcome: string | null }>(access, url,
    `select q.id,q.work_id,w.project_id,q.type,q.stage,q.unit,case when q.closed_at is null then 'open' else 'closed' end as state,q.asked_at::text as asked_at,q.closed_at::text as closed_at,q.outcome
      from questions q join works w on w.id=q.work_id join projects p on p.id=w.project_id`, "q.id", "q.closed_at");
  return { data: rows.map((r) => ({ ...r, asked_at: iso(r.asked_at)!, closed_at: iso(r.closed_at) })), next };
}

const withoutEmail = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutEmail)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "email").map(([key, x]) => [key, withoutEmail(x)])) : value;

export async function auditLogs(access: ApiTokenAccess, url: URL) {
  if (access.projectIds !== null) throw new V1Error(404, "not_found", "Not found");
  const limit = limitOf(url), from = cursorOf(url) ?? url.searchParams.get("after") ?? "0", after = Number(from);
  if (!/^\d{1,10}$/.test(from) || after > 2147483647) throw new V1Error(400, "invalid_parameter", "after must be a non-negative integer");
  const rows = await sql<{ id: number; at: string; actor_name: string; topic: string; action: string; target: string | null; project_id: string | null; project_name: string | null; detail: Record<string, unknown> }>(`select id,at::text as at,actor_name,topic,action,target,project_id,project_name,detail
    from audit_log where id>$1::int order by id limit $2`, [after, limit + 1]);
  return { data: rows.slice(0, limit).map((r) => ({ ...r, at: iso(r.at)!, detail: withoutEmail(r.detail) })), next: rows.length > limit ? cursor(String(rows[limit - 1].id)) : null };
}

const page = (item: Record<string, unknown>) => ({
  type: "object", required: ["data", "next"], additionalProperties: false,
  properties: { data: { type: "array", items: item }, next: { type: ["string", "null"] } },
});
const nullableString = { type: ["string", "null"] };
const errorSchema = { type: "object", required: ["error"], additionalProperties: false, properties: { error: { type: "object", required: ["code", "message"], additionalProperties: false, properties: { code: { type: "string" }, message: { type: "string" } } } } };
const okResponses = (schema: Record<string, unknown>) => ({ "200": { description: "Success", content: { "application/json": { schema } } }, "400": { description: "Invalid request", content: { "application/json": { schema: errorSchema } } }, "401": { description: "Unauthorized", content: { "application/json": { schema: errorSchema } } }, "404": { description: "Not found", content: { "application/json": { schema: errorSchema } } }, "405": { description: "GET only", content: { "application/json": { schema: errorSchema } } }, "429": { description: "Rate limited", content: { "application/json": { schema: errorSchema } } } });
const parameters = {
  project: { name: "project", in: "query", required: false, schema: { type: "string" } }, state: { name: "state", in: "query", required: false, schema: { type: "string", enum: ["open", "closed"] } },
  limit: { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } }, cursor: { name: "cursor", in: "query", required: false, schema: { type: "string" } }, after: { name: "after", in: "query", required: false, schema: { type: "integer", minimum: 0 } },
};
const auth = { security: [{ bearerAuth: [] }] };
export const openapi = {
  openapi: "3.1.0", info: { title: "awflow read API", version: "1" }, paths: {
    "/api/v1/projects": { get: { ...auth, operationId: "listProjects", parameters: [parameters.limit, parameters.cursor], responses: okResponses(page({ id: { type: "string" }, name: { type: "string" }, created_at: { type: "string", format: "date-time" } })) } },
    "/api/v1/works": { get: { ...auth, operationId: "listWorks", parameters: [parameters.project, parameters.limit, parameters.cursor], responses: okResponses(page({ id: { type: "string" }, project_id: { type: "string" }, label: nullableString, lifecycle: nullableString, completed: { type: ["integer", "null"] }, planned: { type: ["integer", "null"] }, stage: nullableString, last_activity: nullableString, owner: nullableString, responsible: nullableString, updated_at: { type: "string", format: "date-time" } })) } },
    "/api/v1/approvals": { get: { ...auth, operationId: "listApprovals", parameters: [parameters.project, parameters.state, parameters.limit, parameters.cursor], responses: okResponses(page({ id: { type: "string" }, work_id: { type: "string" }, project_id: { type: "string" }, stage: { type: "string" }, kind: { type: "string" }, unit: nullableString, state: { type: "string", enum: ["open", "closed"] }, outcome: nullableString, opened_at: { type: "string", format: "date-time" }, closed_at: nullableString, version: { type: "integer" }, requirements: { type: "array", items: { type: "array", items: { type: "string" } } }, decision_count: { type: "integer" } })) } },
    "/api/v1/questions": { get: { ...auth, operationId: "listQuestions", parameters: [parameters.project, parameters.state, parameters.limit, parameters.cursor], responses: okResponses(page({ id: { type: "string" }, work_id: { type: "string" }, project_id: { type: "string" }, type: { type: "string" }, stage: nullableString, unit: nullableString, state: { type: "string", enum: ["open", "closed"] }, asked_at: { type: "string", format: "date-time" }, closed_at: nullableString, outcome: nullableString })) } },
    "/api/v1/audit": { get: { ...auth, operationId: "listAudit", parameters: [parameters.after, parameters.limit, parameters.cursor], responses: okResponses(page({ id: { type: "integer" }, at: { type: "string", format: "date-time" }, actor_name: { type: "string" }, topic: { type: "string" }, action: { type: "string" }, target: nullableString, project_id: nullableString, project_name: nullableString, detail: { type: "object" } })) } },
  }, components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "awf_…" } } },
} as const;
