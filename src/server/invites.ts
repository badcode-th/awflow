import "server-only";
import { hashPassword, newId, newToken, sha256, type User } from "./auth";
import { audit } from "./audit";
import { sql, tx, type Sql } from "./db";
import { accountIsExpired } from "./expiry";
import { HttpError, text } from "./http";
import { clearLoginAttempt, reserveLoginAttempt } from "./auth";

const INVITE_INVALID = "คำเชิญนี้ไม่ถูกต้องหรือหมดอายุแล้ว";
const INVITE_NOT_PENDING = "คำเชิญนี้ใช้ไม่ได้แล้ว";
const INVITE_AUTH = "สร้างคำเชิญได้เฉพาะผู้ดูแลระบบที่เป็นผู้ดูแลโปรเจกต์";
const INVITE_DAYS = 7;

type InviteRow = {
  id: string; project_id: string; project_name: string; inviter_id: string; invited_name: string;
  roles: string[]; token_hash: string; created_at: Date | string; expires_at: Date | string;
  revoked_at: Date | string | null; used_at: Date | string | null;
};

const invalidInvite = (): never => { throw new HttpError(400, INVITE_INVALID, "invite_invalid"); };
const dateValue = (value: Date | string) => new Date(value).getTime();
const live = (row: Pick<InviteRow, "revoked_at" | "used_at" | "expires_at">) => !row.revoked_at && !row.used_at && dateValue(row.expires_at) > Date.now();

export function inviteToken(value: unknown): string {
  if (typeof value !== "string" || value.length < 40 || value.length > 128 || value.trim() !== value || !/^[A-Za-z0-9_-]+$/.test(value)) return invalidInvite();
  return value;
}

const inviteBucket = (kind: "lookup" | "accept", token: string) => `invite:${kind}:${sha256(token)}`;

function suggestedBase(name: string) {
  const base = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 48);
  return base;
}

export async function usernameSuggestion(name: string, q: Sql = sql) {
  const base = suggestedBase(name);
  if (!base) return ""; // a Thai-only name gives no Latin username, so the person types their own
  for (let n = 0; n < 1000; n++) {
    const candidate = n === 0 ? base : `${base.slice(0, Math.max(1, 60 - String(n).length - 1))}.${n}`;
    const [taken] = await q("select 1 from users where lower(username)=lower($1) limit 1", [candidate]);
    if (!taken) return candidate;
  }
  return `${base.slice(0, 50)}.${Date.now().toString(36).slice(-8)}`;
}

async function authority(q: Sql, projectId: string, actorId: string) {
  const [row] = await q<{ project_id: string; project_name: string; is_admin: boolean; is_auditor: boolean; disabled_at: Date | null; expires_on: string | null; member_admin: boolean }>(
    `select p.id as project_id,p.name as project_name,u.is_admin,u.is_auditor,u.disabled_at,u.expires_on::text as expires_on,
      coalesce(m.is_admin,false) as member_admin
     from projects p join users u on u.id=$2 left join members m on m.project_id=p.id and m.user_id=u.id
     where p.id=$1`, [projectId, actorId]);
  if (!row) throw new HttpError(404, "ไม่พบโปรเจกต์นี้");
  if (!row.is_admin || row.is_auditor || row.disabled_at || accountIsExpired(row.expires_on) || !row.member_admin) throw new HttpError(403, INVITE_AUTH);
  return row;
}

async function roleSet(q: Sql) {
  const [row] = await q<{ roles: string[] }>("select roles from org_settings where id=true");
  return new Set(Array.isArray(row?.roles) ? row.roles.filter((role): role is string => typeof role === "string") : []);
}

function checkedRoles(value: unknown, allowed: Set<string>) {
  if (!Array.isArray(value) || value.length > 50 || value.some((role) => typeof role !== "string") || new Set(value).size !== value.length || !value.every((role) => allowed.has(role))) {
    throw new HttpError(400, "บทบาทไม่ถูกต้อง");
  }
  return value as string[];
}

function publicInvite(row: InviteRow, username: string) {
  return { project: { id: row.project_id, name: row.project_name }, invitedName: row.invited_name, roles: row.roles, usernameSuggestion: username, expiresAt: new Date(row.expires_at).toISOString() };
}

async function findByToken(token: string, q: Sql = sql) {
  const [row] = await q<InviteRow>(
    `select i.id,i.project_id,p.name as project_name,i.inviter_id,i.invited_name,i.roles,i.token_hash,i.created_at,i.expires_at,i.revoked_at,i.used_at
     from project_invites i join projects p on p.id=i.project_id where i.token_hash=$1`, [sha256(token)]);
  return row;
}

export async function lookupInvite(token: string) {
  const bucket = inviteBucket("lookup", token);
  if (!await reserveLoginAttempt(bucket)) throw new HttpError(429, "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่");
  const row = await findByToken(token);
  if (!row || !live(row)) invalidInvite();
  await clearLoginAttempt(sql, bucket);
  return publicInvite(row, await usernameSuggestion(row.invited_name));
}

function inviteLink(base: string, token: string) {
  const url = new URL("/invite", base);
  url.hash = token;
  return url.toString();
}

export async function createInvite(actor: User, projectId: string, name: string, roles: unknown, base: string) {
  const invitedName = text(name, "ชื่อที่แสดง", 60);
  const token = newToken();
  const id = newId();
  const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
  await tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const project = await authority(q, projectId, actor.id);
    const selected = checkedRoles(roles, await roleSet(q));
    await q(`insert into project_invites (id,project_id,inviter_id,invited_name,roles,token_hash,expires_at)
      values ($1,$2,$3,$4,$5::jsonb,$6,$7)`, [id, projectId, actor.id, invitedName, JSON.stringify(selected), sha256(token), expiresAt.toISOString()]);
    await audit(q, { action: "invite_created", topic: "member", actorId: actor.id, actorName: actor.name, target: invitedName, projectId, projectName: project.project_name, detail: { inviteId: id, roles: selected } });
  });
  return { id, link: inviteLink(base, token), expiresAt: expiresAt.toISOString() };
}

export async function listInvites(actor: User, projectId: string) {
  await authority(sql, projectId, actor.id);
  const rows = await sql<Pick<InviteRow, "id" | "invited_name" | "roles" | "created_at" | "expires_at">>(
    `select id,invited_name,roles,created_at,expires_at from project_invites
     where project_id=$1 and revoked_at is null and used_at is null and expires_at>now() order by created_at desc,id`, [projectId]);
  return { items: rows.map((row) => ({ id: row.id, invitedName: row.invited_name, roles: row.roles, createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString() })) };
}

export async function revokeInvite(actor: User, projectId: string, inviteId: string) {
  await tx(async (q) => {
    await q("select id from projects where id=$1 for update", [projectId]);
    const project = await authority(q, projectId, actor.id);
    const [invite] = await q<Pick<InviteRow, "id" | "invited_name" | "roles" | "expires_at" | "revoked_at" | "used_at">>(
      "select id,invited_name,roles,expires_at,revoked_at,used_at from project_invites where id=$1 and project_id=$2 for update", [inviteId, projectId]);
    if (!invite) throw new HttpError(404, "ไม่พบคำเชิญนี้");
    if (!live(invite)) throw new HttpError(409, INVITE_NOT_PENDING);
    await q("update project_invites set revoked_at=now() where id=$1", [inviteId]);
    await audit(q, { action: "invite_revoked", topic: "member", actorId: actor.id, actorName: actor.name, target: invite.invited_name, projectId, projectName: project.project_name, detail: { inviteId, roles: invite.roles } });
  });
  return { ok: true };
}

export async function acceptInvite(token: string, username: string, password: string) {
  const bucket = inviteBucket("accept", token);
  if (!await reserveLoginAttempt(bucket)) throw new HttpError(429, "ลองผิดหลายครั้ง รอ 5 นาทีแล้วลองใหม่");
  const passwordHash = await hashPassword(password);
  return tx(async (q) => {
    const [invite] = await q<InviteRow>(
      `select i.id,i.project_id,p.name as project_name,i.inviter_id,i.invited_name,i.roles,i.token_hash,i.created_at,i.expires_at,i.revoked_at,i.used_at
       from project_invites i join projects p on p.id=i.project_id where i.token_hash=$1 for update`, [sha256(token)]);
    if (!invite || !live(invite)) invalidInvite();
    // Serialize acceptance with project-admin changes, inviter disablement, and role changes.
    await q("select id from projects where id=$1 for update", [invite.project_id]);
    await q("select id from users where id=$1 for update", [invite.inviter_id]);
    await q("select project_id from members where project_id=$1 and user_id=$2 for update", [invite.project_id, invite.inviter_id]);
    await q("select id from org_settings where id=true for update");
    const [guard] = await q<{ project_name: string; inviter_name: string; inviter_admin: boolean; inviter_auditor: boolean; inviter_disabled: Date | null; inviter_expires: string | null; member_admin: boolean }>(
      `select p.name as project_name,u.name as inviter_name,u.is_admin as inviter_admin,u.is_auditor as inviter_auditor,
        u.disabled_at as inviter_disabled,u.expires_on::text as inviter_expires,coalesce(m.is_admin,false) as member_admin
       from projects p join users u on u.id=$2 left join members m on m.project_id=p.id and m.user_id=u.id where p.id=$1`, [invite.project_id, invite.inviter_id]);
    const roles = await roleSet(q);
    if (!guard || !guard.inviter_admin || guard.inviter_auditor || guard.inviter_disabled || accountIsExpired(guard.inviter_expires) || !guard.member_admin || !invite.roles.every((role) => roles.has(role))) invalidInvite();
    const id = newId();
    const [person] = await q<{ id: string }>(
      `insert into users (id,username,name,password_hash,is_admin,is_auditor) values ($1,$2,$3,$4,false,false)
       on conflict (username) do nothing returning id`, [id, username, invite.invited_name, passwordHash]);
    if (!person) throw new HttpError(409, "มีชื่อผู้ใช้นี้แล้ว");
    await q("insert into members (project_id,user_id,is_admin,roles) values ($1,$2,false,$3::jsonb)", [invite.project_id, id, JSON.stringify(invite.roles)]);
    await q("update project_invites set used_at=now(),accepted_user_id=$2 where id=$1", [invite.id, id]);
    await clearLoginAttempt(q, bucket);
    await audit(q, { action: "invite_accepted", topic: "member", actorId: id, actorName: invite.invited_name, target: invite.invited_name, projectId: invite.project_id, projectName: invite.project_name, detail: { inviteId: invite.id, roles: invite.roles, username } });
    return { id, username, name: invite.invited_name, project: { id: invite.project_id, name: invite.project_name }, roles: invite.roles };
  });
}

export { INVITE_INVALID };
