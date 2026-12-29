import "server-only";
import net from "node:net";
import { sql, type Sql } from "./db";
import { HttpError, requestIp } from "./http";

const normalize = (value: string) => {
  const trimmed = value.trim();
  if (trimmed.startsWith("::ffff:") && net.isIP(trimmed.slice(7)) === 4) return trimmed.slice(7);
  return trimmed;
};

const bytes = (value: string): { value: Uint8Array; bits: number } | null => {
  const v = normalize(value), version = net.isIP(v);
  if (version === 4) return { value: Uint8Array.from(v.split(".").map(Number)), bits: 32 };
  if (version !== 6) return null;
  const halves = v.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [], right = halves[1] ? halves[1].split(":") : [];
  const expanded = halves.length === 1 ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  if (expanded.length !== 8 || expanded.some((part) => !/^[0-9a-f]{1,4}$/i.test(part))) return null;
  const out = new Uint8Array(16);
  expanded.forEach((part, i) => { const n = Number.parseInt(part, 16); out[i * 2] = n >> 8; out[i * 2 + 1] = n & 255; });
  return { value: out, bits: 128 };
};

type Network = { value: Uint8Array; prefix: number };

const parse = (value: unknown): Network | null => {
  if (typeof value !== "string" || !value.trim()) return null;
  const parts = value.trim().split("/");
  if (parts.length > 2) return null;
  const [rawIp, rawPrefix] = parts;
  const parsed = bytes(rawIp);
  if (!parsed) return null;
  // "10.0.0.0/" ต้องไม่กลายเป็น /0 ซึ่งแปลว่าทุกที่
  if (rawPrefix !== undefined && !/^\d{1,3}$/.test(rawPrefix)) return null;
  const prefix = rawPrefix === undefined ? parsed.bits : Number(rawPrefix);
  if (prefix > parsed.bits) return null;
  return { value: parsed.value, prefix };
};

export const validNetworks = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 50 && value.every((item) => parse(item) !== null);

const contains = (network: Network, client: { value: Uint8Array; bits: number }) => {
  if (network.value.length !== client.value.length) return false;
  const full = Math.floor(network.prefix / 8), rest = network.prefix % 8;
  for (let i = 0; i < full; i++) if (network.value[i] !== client.value[i]) return false;
  return rest === 0 || (network.value[full] & (0xff << (8 - rest))) === (client.value[full] & (0xff << (8 - rest)));
};

export const networkAllows = (allowed: string[], client: string | null | undefined) => {
  if (!allowed.length) return true;
  const parsedClient = client ? bytes(client) : null;
  return parsedClient !== null && allowed.some((item) => {
    const network = parse(item);
    return network !== null && contains(network, parsedClient);
  });
};

export async function enforceNetwork(q: Sql = sql) {
  const [settings] = await q<{ allowed_networks: string[] | null }>("select allowed_networks from org_settings where id=true");
  const allowed = Array.isArray(settings?.allowed_networks) ? settings.allowed_networks : [];
  if (!networkAllows(allowed, requestIp.getStore())) throw new HttpError(403, "เครือข่ายนี้ไม่ได้รับอนุญาต", "network");
}

export const clientNetworkAllowed = (allowed: string[]) => networkAllows(allowed, requestIp.getStore());
