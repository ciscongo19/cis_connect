import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { DomainError, isDomainError, type DomainErrorCode } from "@/shared/domain/errors";
import type { Actor } from "@/shared/domain/access";
import { SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";
import { container } from "@/container";

const STATUS: Record<DomainErrorCode, number> = {
  VALIDATION: 422,
  NOT_FOUND: 404,
  FORBIDDEN: 403,
  UNAUTHENTICATED: 401,
  CONFLICT: 409,
  RATE_LIMITED: 429,
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MAX_JSON_BYTES = 1024 * 1024;

export function clientIp(req: NextRequest): string | null {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
}

/**
 * Protection CSRF : toute requête modifiante doit provenir de la même origine.
 * Complète le cookie SameSite=Lax.
 */
function assertSameOrigin(req: NextRequest) {
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin) {
    try {
      if (new URL(origin).host === host) return;
    } catch {
      /* origine invalide */
    }
    throw DomainError.forbidden("Origine de la requête refusée.");
  }
  if (req.headers.get("sec-fetch-site") !== "same-origin") throw DomainError.forbidden("Origine de la requête refusée.");
}

export function errorResponse(error: unknown): NextResponse {
  if (isDomainError(error)) {
    return NextResponse.json({ error: error.message, code: error.code, details: error.details }, { status: STATUS[error.code] });
  }
  console.error("[api]", error);
  return NextResponse.json({ error: "Erreur interne du serveur.", code: "INTERNAL" }, { status: 500 });
}

export async function readJson(req: NextRequest): Promise<unknown> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_JSON_BYTES) throw DomainError.validation("Requête trop volumineuse.");
  try {
    return await req.json();
  } catch {
    throw DomainError.validation("Corps de requête JSON invalide.");
  }
}

type Context<P> = { params: Promise<P> };

/** Données privées : jamais conservées par un cache, sauf si la route le décide (images versionnées). */
function withCachePolicy(response: Response): Response {
  if (!response.headers.has("Cache-Control")) response.headers.set("Cache-Control", "no-store");
  return response;
}

interface HandlerArgs<P> {
  req: NextRequest;
  params: P;
  ip: string | null;
}

/** Route publique (connexion, activation) : CSRF + gestion d'erreurs. */
export function publicRoute<P = Record<string, never>>(handler: (args: HandlerArgs<P>) => Promise<unknown>) {
  return async (req: NextRequest, context: Context<P>) => {
    try {
      assertSameOrigin(req);
      const result = await handler({ req, params: await context.params, ip: clientIp(req) });
      return withCachePolicy(result instanceof Response ? result : NextResponse.json(result ?? { ok: true }));
    } catch (error) {
      return withCachePolicy(errorResponse(error));
    }
  };
}

/** Route authentifiée : la session est re-vérifiée côté serveur à chaque appel. */
export function authedRoute<P = Record<string, never>>(handler: (args: HandlerArgs<P> & { actor: Actor }) => Promise<unknown>) {
  return publicRoute<P>(async (args) => {
    const actor = await container().auth.resolveActor(args.req.cookies.get(SESSION_COOKIE)?.value);
    if (!actor) throw DomainError.unauthenticated();
    return handler({ ...args, actor });
  });
}

export function optionalDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
