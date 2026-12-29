import type { SyncRequest, SyncResponse } from "../../../../../packages/connector/src/protocol";
import { addEvents, ingest, jobsFor } from "@/server/core";
import { sql } from "@/server/db";
import { body, handle, HttpError } from "@/server/http";
import { requireMachine } from "@/server/machine";
import { scheduleWebhookSend } from "@/server/webhooks";
import { syncWiki } from "@/server/wiki";
import { expireAccounts } from "@/server/expiry";
import { syncImages } from "@/server/images";

export const POST = handle(async (req): Promise<SyncResponse> => {
  await expireAccounts();
  const m = await requireMachine(req);
  const b = await body<SyncRequest>(req);
  await sql("update machines set aidlc_version=$2 where id=$1", [m.id, b.aidlcVersion ?? null]);
  if (Array.isArray(b.works)) await ingest(m.project_id, m.id, b.works);
  if (Array.isArray(b.events)) await addEvents(m.project_id, m.id, b.events);
  // เอกสารที่รับไม่ได้ต้องไม่ขวางคำสั่งที่รอส่งถึง agent
  const wiki = b.wiki ? await syncWiki(m.project_id, m.id, b.wiki).catch((e) => { if (e instanceof HttpError) return null; throw e; }) : null;
  // Images are optional and must never prevent approval/question deliveries.
  const images = b.images ? await syncImages(m.project_id, b.images).catch((e) => { if (e instanceof HttpError) return null; throw e; }) : null;
  scheduleWebhookSend();
  return { project: m.project, jobs: await jobsFor(m.id), ...(wiki ? { wikiNeed: wiki.need } : {}), ...(images ? { imageNeed: images.need } : {}) };
});
