import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual, createHash } from "node:crypto";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export async function POST(req: NextRequest) {
  const { email, password } = await req.json().catch(() => ({}));
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;

  if (!adminEmail || !adminPassword) {
    return NextResponse.json({ error: "Servidor sem ADMIN_EMAIL/ADMIN_PASSWORD configurados." }, { status: 500 });
  }
  if (
    typeof email !== "string" || typeof password !== "string" ||
    !safeEqual(email.trim().toLowerCase(), adminEmail.trim().toLowerCase()) ||
    !safeEqual(password, adminPassword)
  ) {
    return NextResponse.json({ error: "E-mail ou senha incorretos." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    // "secure" só com HTTPS: o Safari recusa cookie seguro em http://localhost
    secure: (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https"),
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
