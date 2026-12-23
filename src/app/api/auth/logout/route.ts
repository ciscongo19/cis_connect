import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/shared/infrastructure/session-cookie";
import { publicRoute } from "@/server/http";
import { container } from "@/container";

export const POST = publicRoute(async ({ req, ip }) => {
  await container().auth.logout(req.cookies.get(SESSION_COOKIE)?.value, ip);
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(SESSION_COOKIE);
  return response;
});
