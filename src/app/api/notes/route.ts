import { NextRequest, NextResponse } from "next/server";
import { badRequest, parseId, studioRoute } from "@/lib/api/http";
import { addNote } from "@/lib/episodes";

const TARGETS = ["script", "scene", "character", "scenario"] as const;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const targetType = TARGETS.find((t) => t === body?.targetType);
  const targetId = parseId(String(body?.targetId));
  if (!targetType || !targetId) return badRequest("Alvo inválido.");
  return studioRoute(() =>
    NextResponse.json(
      addNote({
        targetType,
        targetId,
        author: "user",
        content: String(body?.content ?? ""),
        versionId: body?.versionId ? parseId(String(body.versionId)) : null,
        timecode: Number.isFinite(body?.timecode) ? Number(body.timecode) : null,
      }),
      { status: 201 },
    ),
  );
}
