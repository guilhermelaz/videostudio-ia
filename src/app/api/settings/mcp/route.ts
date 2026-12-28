import { NextResponse } from "next/server";
import { revokeMcpToken, rotateMcpToken } from "@/lib/mcp/auth";

/** Gera um token novo (o anterior para de valer) e o devolve uma única vez. */
export async function POST() {
  return NextResponse.json({ token: rotateMcpToken(), createdAt: Date.now() });
}

export async function DELETE() {
  revokeMcpToken();
  return NextResponse.json({ ok: true });
}
