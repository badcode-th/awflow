import { createHash } from "node:crypto";
import type { ConnectorEvent, DeliveryJob, DeliveryReport, SyncRequest, SyncResponse } from "./protocol";
import { fileTurnStore, redact, snapshot, type Scan, type TurnStore } from "./snapshot";
import { scanWiki, wikiBatch, type WikiCache } from "./wiki";
import type { AgentResult } from "./agent";
import { say } from "./say";
import { imageBatch, scanImages, type ImageCache } from "./images";

export interface Deps {
  root: string;
  build?: string;
  sync(req: SyncRequest): Promise<SyncResponse>;
  report(id: string, r: DeliveryReport): Promise<void>;
  busy(session: string): Promise<boolean>;
  send(session: string, message: string): Promise<AgentResult>;
  log(s: string): void;
  turns?: TurnStore;
  noCommits?: boolean;
}

export class Runner {
  private lastHash = "";
  private events: ConnectorEvent[] = [];
  /** งานละหนึ่งเทิร์นเท่านั้น และคำสั่งเดียวกันไม่ส่งสองครั้ง */
  private running = new Map<string, Promise<void>>();
  private sent = new Set<string>();
  private wikiCache: WikiCache = new Map();
  private wikiManifest = "";
  private wikiNeed = new Set<string>();
  private imageCache: ImageCache = new Map();
  private imageManifest = "";
  private imageNeed = new Set<string>();
  private turns: TurnStore;
  constructor(private d: Deps) { this.turns = d.turns ?? fileTurnStore(); }

  async tick() {
    const { scan, jobs } = await this.push();
    for (const job of jobs) {
      const key = `${job.space}/${job.dir}`;
      if (this.running.has(key)) continue;
      const p = this.deliver(job, scan)
        .catch((e) => this.d.log(say(`ส่งรายการ ${job.id} ไม่สำเร็จ: ${(e as Error).message}`, `Could not send ${job.id}: ${(e as Error).message}`)))
        .finally(() => this.running.delete(key));
      this.running.set(key, p);
    }
  }
  async idle() { await Promise.all(this.running.values()); }

  private async push(): Promise<{ scan: Scan; jobs: DeliveryJob[] }> {
    const scan = await snapshot(this.d.root, { turns: this.turns, commits: !this.d.noCommits });
    const wiki = await scanWiki(this.d.root, this.wikiCache).catch(() => null); // อ่านเอกสารไม่ได้ ต้องไม่หยุดการส่งผลอนุมัติ
    const images = await scanImages(this.d.root, this.imageCache).catch(() => null); // ไฟล์ภาพอ่านไม่ได้ ต้องไม่หยุดการส่งผลอนุมัติ
    const hash = createHash("sha256").update(JSON.stringify(scan.works)).digest("hex");
    const events = this.events;
    this.events = [];
    const manifest = wiki ? JSON.stringify({ files: wiki.files, skipped: wiki.skipped }) : this.wikiManifest;
    const sendWiki = !!wiki && (manifest !== this.wikiManifest || this.wikiNeed.size > 0);
    const imageManifest = images ? JSON.stringify({ files: images.files, skipped: images.skipped }) : this.imageManifest;
    const sendImages = !!images && (imageManifest !== this.imageManifest || this.imageNeed.size > 0);
    try {
      const wikiPayload = sendWiki && wiki ? wikiBatch(wiki, this.wikiNeed) : undefined;
      const imagePayload = sendImages && images ? await imageBatch(this.d.root, images, this.imageNeed) : undefined;
      const res = await this.d.sync({ aidlcVersion: scan.aidlcVersion, ...(this.d.build ? { build: this.d.build } : {}), stages: scan.stages, plan: scan.plan, repos: scan.repos, works: hash === this.lastHash ? null : scan.works, events, ...(wikiPayload ? { wiki: wikiPayload } : {}), ...(imagePayload ? { images: imagePayload } : {}) });
      this.lastHash = hash;
      if (sendWiki) this.wikiManifest = manifest;
      if (sendWiki) this.wikiNeed = new Set(res.wikiNeed ?? []);
      if (sendImages) this.imageManifest = imageManifest;
      if (sendImages) this.imageNeed = new Set(res.imageNeed ?? []);
      return { scan, jobs: res.jobs };
    } catch (e) {
      this.events = [...events, ...this.events];
      throw e;
    }
  }

  private async deliver(job: DeliveryJob, scan: Scan) {
    const key = `${job.space}/${job.dir}`;
    const session = scan.sessions.get(key);
    const work = scan.works.find((w) => w.space === job.space && w.dir === job.dir);
    const gate = work?.gates.find((g) => g.stage === job.stage && g.key === job.gateKey);
    if (job.kind === "answer") {
      const question = work?.questions.find((q) => q.key === job.gateKey);
      const ref = scan.questionRefs.get(`${key}/${job.gateKey}`);
      if (!question || !ref) return this.d.report(job.id, { status: "stale", error: "คำถามนี้ปิดไปแล้ว" });
      if (question.digest !== job.digest) return this.d.report(job.id, { status: "stale", error: "คำถามเปลี่ยนไปแล้ว" });
      if (!ref.chat) return this.d.report(job.id, { status: "failed", error: "ไม่พบแชตเดิมของงานนี้บนเครื่อง" });
      return this.deliverToChat(job, ref.chat, key, "ส่งคำตอบเข้าแชตแล้ว");
    }
    if (!gate) return this.d.report(job.id, { status: "stale", error: "gate นี้ไม่ได้เปิดอยู่บนเครื่องแล้ว" });
    if (gate.digest !== job.digest) return this.d.report(job.id, { status: "stale", error: "เอกสารบนเครื่องไม่ใช่ฉบับที่อนุมัติ" });
    const gateSession = scan.gateRefs.get(`${key}/${job.gateKey}`) ?? session;
    if (!gateSession) return this.d.report(job.id, { status: "failed", error: "ไม่พบแชตเดิมของงานนี้บนเครื่อง" });
    return this.deliverToChat(job, gateSession, key, job.kind === "approve" ? "ส่งผลอนุมัติเข้าแชตแล้ว" : "ส่งคำขอแก้ไขเข้าแชตแล้ว");
  }

  private async deliverToChat(job: DeliveryJob, session: string, key: string, startedText: string) {
    if (this.sent.has(job.id)) return;
    if (await this.d.busy(session)) return this.d.log(say(`${key}: แชตกำลังทำงานอยู่ จะลองใหม่`, `${key}: the chat is busy, trying again`));

    const event = (kind: ConnectorEvent["kind"], text: string) =>
      this.events.push({ space: job.space, dir: job.dir, stage: job.stage, kind, text: redact(text), at: new Date().toISOString() });
    await this.d.report(job.id, { status: "sent" });
    this.sent.add(job.id);
    event("agent_started", startedText);
    this.d.log(say(`${key}: ส่งเข้าแชต ${session.slice(0, 8)}`, `${key}: sent to chat ${session.slice(0, 8)}`));
    const r = await this.d.send(session, job.message);
    event(r.ok ? "agent_finished" : "error", r.text || "จบการทำงาน");
    if (r.ok) await this.turns.save(key, { session, endedAt: Date.now(), reply: r.text });
    // ส่งภาพล่าสุดก่อน เว็บจะได้เห็นว่า gate ปิดแล้วหรือยัง
    await this.push();
    await this.d.report(job.id, r.ok ? { status: "finished" } : { status: "failed", error: redact(r.text) });
    this.d.log(say(`${key}: agent ${r.ok ? "จบเทิร์นแล้ว" : "มีปัญหา"}`, `${key}: agent ${r.ok ? "finished its turn" : "had a problem"}`));
  }
}
