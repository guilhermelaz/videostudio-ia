import { NextRequest, NextResponse } from "next/server";
import { asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { characters, creations, projects, scenarios, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { modelLabel } from "@/lib/models";
import { slug } from "@/lib/settings";
import { readDataFile } from "@/lib/storage";
import { buildZip, type ZipEntry } from "@/lib/zip";

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

function usd(value: number | null | undefined): string {
  return value ? `US$ ${value.toFixed(4)}` : "—";
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const project = db.select().from(projects).where(eq(projects.id, id)).get();
  if (!project) return notFound("Projeto não encontrado");

  const rows = db
    .select()
    .from(creations)
    .where(eq(creations.projectId, id))
    .orderBy(asc(creations.sortOrder), asc(creations.id))
    .all();
  const allVersions = rows.length
    ? db
        .select()
        .from(versions)
        .where(inArray(versions.creationId, rows.map((c) => c.id)))
        .all()
    : [];

  const characterNames = db
    .select()
    .from(characters)
    .where(eq(characters.projectId, id))
    .all()
    .map((c) => c.name);
  const scenarioNames = db
    .select()
    .from(scenarios)
    .where(eq(scenarios.projectId, id))
    .all()
    .map((s) => s.name);

  const entries: ZipEntry[] = [];
  const lines: string[] = [
    `# ${project.name}`,
    "",
    characterNames.length ? `**Personagens:** ${characterNames.join(", ")}` : "**Personagens:** —",
    scenarioNames.length ? `**Cenários:** ${scenarioNames.join(", ")}` : "**Cenários:** —",
    "",
  ];

  let total = 0;
  let index = 0;

  for (const creation of rows) {
    const own = allVersions.filter((v) => v.creationId === creation.id);
    const current =
      own.find((v) => v.id === creation.currentVersionId) ??
      [...own].sort((a, b) => b.number - a.number)[0];
    total += own.reduce((sum, v) => sum + (v.costUsd ?? 0), 0);

    index += 1;
    const folder = creation.kind === "video" ? "videos" : "imagens";
    const base = `${String(index).padStart(2, "0")}-${slug(creation.name, "criacao")}`;

    lines.push(`## ${index}. ${creation.name} (${creation.kind === "video" ? "vídeo" : "imagem"})`);

    if (!current || current.status !== "completed" || !current.filePath) {
      lines.push("", `- **Status:** ${current?.status ?? "sem versões"} — nada exportado`, "");
      continue;
    }

    const ext = current.kind === "video" ? "mp4" : "png";
    const name = `${folder}/${base}-v${current.number}.${ext}`;
    try {
      entries.push({ name, data: readDataFile(current.filePath) });
    } catch {
      lines.push("", "- **Status:** arquivo não encontrado no disco", "");
      continue;
    }

    const params = current.params ? (JSON.parse(current.params) as Record<string, unknown>) : {};
    lines.push(
      "",
      `- **Arquivo:** \`${name}\``,
      `- **Versão:** v${current.number} de ${own.length}`,
      `- **Modelo:** ${modelLabel(current.model)}`,
      current.kind === "video"
        ? `- **Formato:** ${params.duration ?? "?"}s · ${params.resolution ?? "?"} · ${params.aspectRatio ?? "?"}${params.generateAudio ? " · com áudio" : " · sem áudio"}`
        : `- **Formato:** ${params.resolution ?? "?"} · ${params.aspectRatio ?? "?"}`,
      `- **Custo:** ${usd(current.costUsd)}`,
      "",
      "**Prompt:**",
      "",
      "```",
      current.prompt ?? "",
      "```",
      "",
    );
  }

  lines.push("---", "", `**Custo total do projeto:** ${usd(total)}`, "");
  entries.push({ name: "shotlist.md", data: Buffer.from(lines.join("\n"), "utf8") });

  const zip = buildZip(entries);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(zip.length),
      "Content-Disposition": `attachment; filename="${slug(project.name, "projeto")}.zip"`,
    },
  });
}
