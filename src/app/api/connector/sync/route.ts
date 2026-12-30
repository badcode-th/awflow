import type { SyncRequest, SyncResponse } from "../../../../../packages/connector/src/protocol";
import { addEvents, ingest, jobsFor } from "@/server/core";
import { sql } from "@/server/db";
import { body, handle, HttpError, SYNC_BODY } from "@/server/http";
import { requireMachine } from "@/server/machine";
import { scheduleWebhookSend } from "@/server/webhooks";
import { saveStages } from "@/server/stages";
import { saveInstalled } from "@/server/plan";
import { saveRepos } from "@/server/repos";
import { syncWiki } from "@/server/wiki";
import { expireAccounts } from "@/server/expiry";
import { syncImages } from "@/server/images";
import { takeFix } from "@/server/issues";

export const POST = handle(async (req): Promise<SyncResponse> => {
  await expireAccounts();
  const m = await requireMachine(req);
  const b = await body<SyncRequest>(req, SYNC_BODY);
  const build = typeof b.build === "string" && /^[0-9a-f]{12}$/.test(b.build) ? b.build : null;
  await sql("update machines set aidlc_version=$2,connector_build=$3 where id=$1", [m.id, b.aidlcVersion ?? null, build]);
  await saveStages(sql, m.project_id, b.stages);
  await saveInstalled(sql, m.project_id, m.id, b.stages, b.plan);
  await saveRepos(sql, m.id, b.repos);
  if (Array.isArray(b.works)) await ingest(m.project_id, m.id, b.works);
  if (Array.isArray(b.events)) await addEvents(m.project_id, m.id, b.events);
  // เอกสารที่รับไม่ได้ต้องไม่ขวางคำสั่งที่รอส่งถึง agent
  const wiki = b.wiki ? await syncWiki(m.project_id, m.id, b.wiki).catch((e) => { if (e instanceof HttpError) return null; throw e; }) : null;
  // Images are optional and must never prevent approval/question deliveries.
  const images = b.images ? await syncImages(m.project_id, b.images).catch((e) => { if (e instanceof HttpError) return null; throw e; }) : null;
  scheduleWebhookSend();
  const fix = b.autofix === true ? await takeFix(m) : null;
  return { project: m.project, ...(fix ? { fix } : {}), jobs: await jobsFor(m.id), ...(wiki ? { wikiNeed: wiki.need } : {}), ...(images ? { imageNeed: images.need } : {}) };
});
