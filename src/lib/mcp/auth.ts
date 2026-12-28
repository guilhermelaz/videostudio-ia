import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { settings } from "../db/schema";

const KEY = "mcp_token";

type Stored = { hash: string; createdAt: number };

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function stored(): Stored | null {
  const row = getDb().select().from(settings).where(eq(settings.key, KEY)).get();
  if (!row) return null;
  try {
    return JSON.parse(row.value) as Stored;
  } catch {
    return null;
  }
}

export function mcpTokenCreatedAt(): number | null {
  return stored()?.createdAt ?? null;
}

/** Cria o token e invalida o anterior. Só o hash fica no banco: o valor aparece uma vez. */
export function rotateMcpToken(): string {
  const token = `vs_${randomBytes(32).toString("base64url")}`;
  const value = JSON.stringify({ hash: sha256(token), createdAt: Date.now() } satisfies Stored);
  getDb()
    .insert(settings)
    .values({ key: KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value } })
    .run();
  return token;
}

export function revokeMcpToken() {
  getDb().delete(settings).where(eq(settings.key, KEY)).run();
}

export function checkMcpToken(header: string | null): boolean {
  const token = /^Bearer\s+(\S+)$/i.exec(header ?? "")?.[1];
  const current = stored();
  return Boolean(token && current && same(sha256(token), current.hash));
}

// ── links temporários ────────────────────────────────────────────────────────

export type LinkPayload =
  | { kind: "episode"; id: number; mediaRoot: string | null; onlyApproved: boolean }
  | {
      kind: "upload";
      target: "character" | "scenario" | "project" | "scene";
      id: number;
      label: string | null;
      /** Personagem e cenário: a imagem é a folha pronta, não uma referência para gerá-la. */
      asSheet?: boolean;
    };

/**
 * O prefixo separa estes links do cookie de sessão, que usa o mesmo segredo: um
 * link de download nunca pode servir como login.
 */
function sign(payload: string): string {
  const secret = process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD;
  if (!secret) throw new Error("Defina SESSION_SECRET no .env");
  return createHmac("sha256", secret).update(`studio-link:${payload}`).digest("base64url");
}

export function createLink(base: string, data: LinkPayload, minutes: number): string {
  const payload = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + minutes * 60_000 })).toString("base64url");
  return `${base}/api/mcp/link/${payload}.${sign(payload)}`;
}

export function readLink(token: string): LinkPayload | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature || !same(signature, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as LinkPayload & { exp: number };
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

/** Endereço pelo qual o cliente chegou aqui, respeitando o proxy da VPS. */
export function publicBase(req: Request): string {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}
