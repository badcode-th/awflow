import type { SyncRequest, SyncResponse } from "../../../../../packages/connector/src/protocol";
import { addEvents, ingest, jobsFor } from "@/server/core";
import { sql } from "@/server/db";
import { body, handle } from "@/server/http";
import { requireMachine } from "@/server/machine";
import { scheduleWebhookSend } from "@/server/webhooks";

export const POST = handle(async (req): Promise<SyncResponse> => {
  const m = await requireMachine(req);
  const b = await body<SyncRequest>(req);
  await sql("update machines set aidlc_version=$2 where id=$1", [m.id, b.aidlcVersion ?? null]);
  if (Array.isArray(b.works)) await ingest(m.project_id, m.id, b.works);
  if (Array.isArray(b.events)) await addEvents(m.project_id, m.id, b.events);
  scheduleWebhookSend();
  return { project: m.project, jobs: await jobsFor(m.id) };
});
