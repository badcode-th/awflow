import { createHash } from "node:crypto";
import type { ConnectorEvent, DeliveryJob, FixJob, DeliveryReport, SyncRequest, SyncResponse } from "./protocol";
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
  /** หน้าต่างแชตยังเปิดอยู่ไหม */
  open?(session: string): Promise<boolean>;
  /** จำนวน commit ที่โฟลเดอร์เหล่านี้ตามหลัง remote รวมกัน */
  behind?(paths: string[]): Promise<number>;
  /** เจ้าของเครื่องเปิดให้แก้ bug เองอยู่ไหม */
  autofix?(): boolean;
  fix?(job: FixJob): Promise<AgentResult>;
  fixed?(id: string, r: AgentResult): Promise<void>;
  notice?(text: string): void;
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
  /** รายการที่บอกเว็บแล้วว่ารออยู่ ค่าคือจำนวน commit ที่ตามหลัง 0 คือรอปิดแชต */
  private waiting = new Map<string, number>();
  private wikiCache: WikiCache = new Map();
  private wikiManifest = "";
  private wikiNeed = new Set<string>();
  private imageCache: ImageCache = new Map();
  private imageManifest = "";
  private imageNeed = new Set<string>();
  private turns: TurnStore;
  constructor(private d: Deps) { this.turns = d.turns ?? fileTurnStore(); }

  async tick() {
    const { scan, jobs, fix } = await this.push();
    if (fix) this.startFix(fix);
    for (const job of jobs) {
      const key = `${job.space}/${job.dir}`;
      if (this.running.has(key)) continue;
      const p = this.deliver(job, scan)
        .catch((e) => this.d.log(say(`ส่งรายการ ${job.id} ไม่สำเร็จ: ${(e as Error).message}`, `Could not send ${job.id}: ${(e as Error).message}`)))
        .finally(() => this.running.delete(key));
      this.running.set(key, p);
    }
  }
  get busy() { return this.running.size > 0; }
  async idle() { await Promise.all(this.running.values()); }

  private startFix(job: FixJob) {
    const p = (async () => {
      this.d.log(say(`เปิดงานแก้ bug อัตโนมัติ: ${job.title}`, `Starting an automatic bug fix: ${job.title}`));
      const r = await this.d.fix!(job).catch((e) => ({ ok: false, text: (e as Error).message }));
      await this.push(false);
      await this.d.fixed?.(job.id, { ok: r.ok, text: redact(r.text).slice(0, 1000) });
    })().catch((e) => this.d.log(say(`รายงานผลงานแก้ไม่ได้: ${(e as Error).message}`, `Could not report the fix: ${(e as Error).message}`)))
      .finally(() => this.running.delete("autofix"));
    this.running.set("autofix", p);
  }

  private async push(ask = true): Promise<{ scan: Scan; jobs: DeliveryJob[]; fix?: FixJob }> {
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
      const autofix = ask && !this.running.size && this.d.autofix?.() && this.d.fix;
      const res = await this.d.sync({ ...(autofix ? { autofix: true } : {}), aidlcVersion: scan.aidlcVersion, ...(this.d.build ? { build: this.d.build } : {}), stages: scan.stages, plan: scan.plan, repos: scan.repos, works: hash === this.lastHash ? null : scan.works, events, ...(wikiPayload ? { wiki: wikiPayload } : {}), ...(imagePayload ? { images: imagePayload } : {}) });
      this.lastHash = hash;
      if (sendWiki) this.wikiManifest = manifest;
      if (sendWiki) this.wikiNeed = new Set(res.wikiNeed ?? []);
      if (sendImages) this.imageManifest = imageManifest;
      if (sendImages) this.imageNeed = new Set(res.imageNeed ?? []);
      return { scan, jobs: res.jobs, ...(res.fix && autofix ? { fix: res.fix } : {}) };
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
      return this.deliverToChat(job, ref.chat, key, "ส่งคำตอบเข้าแชตแล้ว", scan);
    }
    if (!gate) return this.d.report(job.id, { status: "stale", error: "gate นี้ไม่ได้เปิดอยู่บนเครื่องแล้ว" });
    if (gate.digest !== job.digest) return this.d.report(job.id, { status: "stale", error: "เอกสารบนเครื่องไม่ใช่ฉบับที่อนุมัติ" });
    const gateSession = scan.gateRefs.get(`${key}/${job.gateKey}`) ?? session;
    if (!gateSession) return this.d.report(job.id, { status: "failed", error: "ไม่พบแชตเดิมของงานนี้บนเครื่อง" });
    return this.deliverToChat(job, gateSession, key, job.kind === "approve" ? "ส่งผลอนุมัติเข้าแชตแล้ว" : "ส่งคำขอแก้ไขเข้าแชตแล้ว", scan);
  }

  /** บอกเว็บและคนบนเครื่องครั้งเดียว คืน false เมื่อเว็บรุ่นเก่าไม่รู้จักสถานะนี้ ซึ่งจะไม่มีปุ่มให้ส่งเลย จึงต้องส่งตามเดิม */
  private async wait(job: DeliveryJob, key: string, behind = 0): Promise<boolean> {
    if (this.waiting.get(job.id) === behind) return true;
    try { await this.d.report(job.id, behind ? { status: "waiting", behind } : { status: "waiting" }); }
    catch (e) { if ((e as { status?: number }).status === 400) return false; throw e; }
    this.waiting.set(job.id, behind);
    if (behind) {
      this.d.log(say(`${key}: ตามหลัง remote ${behind} commit รอ pull ก่อนจึงส่ง`, `${key}: ${behind} commits behind the remote, sending after a pull`));
      this.d.notice?.(say(`มีผลจากเว็บรอส่ง ${key} เครื่องนี้ตามหลัง remote ${behind} commit pull ก่อนแล้วจะส่งให้เอง`, `An answer from the web is waiting for ${key}. This machine is ${behind} commits behind. Pull and it is sent`));
      return true;
    }
    this.d.log(say(`${key}: แชตยังเปิดอยู่ รอปิดก่อนจึงส่ง`, `${key}: the chat is still open, sending after it is closed`));
    this.d.notice?.(say(`มีผลจากเว็บรอส่ง ${key} ปิดแชตของงานนี้แล้วจะส่งให้เอง จากนั้นเปิดกลับด้วย claude --resume หรือ codex resume`, `An answer from the web is waiting for ${key}. Close that chat and it is sent. Then reopen it with claude --resume or codex resume`));
    return true;
  }

  private async deliverToChat(job: DeliveryJob, session: string, key: string, startedText: string, scan: Scan) {
    if (this.sent.has(job.id)) return;
    if (await this.d.busy(session)) return this.d.log(say(`${key}: แชตกำลังทำงานอยู่ จะลองใหม่`, `${key}: the chat is busy, trying again`));
    // agent ต้องไม่ทำต่อจากโค้ดเก่า เว้นแต่คนบนเว็บกดให้ส่งเลย
    const behind = job.force ? 0 : await this.d.behind?.([".", ...(scan.repos ?? []).filter((x) => x.state === "ok").map((x) => x.path)]) ?? 0;
    if (behind && await this.wait(job, key, behind)) return;
    // หน้าต่างที่เปิดอยู่ไม่เห็นข้อความที่ส่งจากที่อื่น จึงรอให้ปิดก่อน เว้นแต่คนบนเว็บกดให้ส่งเลย
    if (!job.force && await this.d.open?.(session) && await this.wait(job, key)) return;
    this.waiting.delete(job.id);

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
