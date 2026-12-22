import { NextRequest, NextResponse } from "next/server";
import { hasApiKey } from "@/lib/providers";
import { readDefaults, totalCostUsd, writeDefaults } from "@/lib/settings";

export async function GET() {
  return NextResponse.json({
    hasApiKey: hasApiKey(),
    defaults: readDefaults(),
    totalCostUsd: totalCostUsd(),
  });
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const incoming = body?.defaults;
  if (!incoming || typeof incoming !== "object") {
    return NextResponse.json({ error: "Envie os padrões a salvar." }, { status: 400 });
  }
  writeDefaults(incoming as Record<string, string>);
  return NextResponse.json({ ok: true });
}
