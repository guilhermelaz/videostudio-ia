import { NextRequest, NextResponse } from "next/server";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { buildEpisodeZip, planExport } from "@/lib/episode-export";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

/** `?resumo=1` só descreve o que sairia; sem ele, baixa o ZIP. */
export async function GET(req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");
  const query = req.nextUrl.searchParams;
  const opts = { mediaRoot: query.get("pasta"), onlyApproved: query.get("aprovados") === "1" };
  const plan = await planExport(id, opts);
  if (!plan) return notFound("Episódio não encontrado");

  if (query.get("resumo") === "1") {
    return NextResponse.json({
      scenes: plan.items.length,
      seconds: plan.seconds,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      skipped: plan.skipped,
      warnings: plan.warnings,
    });
  }
  if (plan.items.length === 0) return badRequest("Nenhuma cena tem vídeo para exportar.");
  const zip = await buildEpisodeZip(plan, opts);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zip.length),
      "Content-Disposition": `attachment; filename="${plan.folder}.zip"`,
    },
  });
}
