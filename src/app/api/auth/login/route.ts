import { NextResponse } from "next/server";
import { z } from "zod";
import { DomainError } from "@/shared/domain/errors";
import { SESSION_COOKIE, sessionCookieOptions } from "@/shared/infrastructure/session-cookie";
import { publicRoute, readJson } from "@/server/http";
import { container } from "@/container";

const schema = z.object({ email: z.string().max(191), password: z.string().min(1).max(200) });

export const POST = publicRoute(async ({ req, ip }) => {
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) throw DomainError.validation("E-mail et mot de passe requis.");
  const { token, expiresAt } = await container().auth.login({
    ...parsed.data,
    ip,
    userAgent: req.headers.get("user-agent"),
  });
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  return response;
});
