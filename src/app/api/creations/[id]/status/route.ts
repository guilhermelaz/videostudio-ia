import { NextRequest, NextResponse } from "next/server";
import { and, asc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { chatMessages, creations, projects, versions } from "@/lib/db/schema";
import { badRequest, notFound, parseId } from "@/lib/api/http";
import { creationDir } from "@/lib/creation";
import { modelLabel } from "@/lib/models";
import { explainProviderError } from "@/lib/provider-errors";
import { getProvider } from "@/lib/providers";
import { writeDataFile } from "@/lib/storage";
import { extractPoster, probeDuration } from "@/lib/video";

export const maxDuration = 300;

/** Por quanto tempo insistir num job quando a consulta ou o download falham. */
const GIVE_UP_MS = 2 * 60 * 60 * 1000;

type Ctx = { params: Promise<{ id: string }> };

/**
 * O cliente faz poll a cada 10s e vários polls podem se cruzar; sem isso o mesmo
 * job seria baixado duas vezes e gravaria o arquivo em paralelo.
 */
const globalForLocks = globalThis as unknown as { __videoLocks?: Set<number> };
const inFlight = (globalForLocks.__videoLocks ??= new Set<number>());

function reply(creationId: number) {
  const db = getDb();
  return NextResponse.json({
    creation: db.select().from(creations).where(eq(creations.id, creationId)).get(),
    versions: db
      .select()
      .from(versions)
      .where(eq(versions.creationId, creationId))
      .orderBy(asc(versions.number))
      .all(),
    messages: db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.creationId, creationId))
      .orderBy(asc(chatMessages.createdAt), asc(chatMessages.id))
      .all(),
  });
}

/** Reescreve a mensagem que anunciou o job, para o chat refletir o desfecho. */
function updateJobMessage(versionId: number, content: string, error: string | null) {
  const db = getDb();
  const message = db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.versionId, versionId))
    .orderBy(asc(chatMessages.id))
    .get();
  if (!message) return;
  db.update(chatMessages).set({ content, error }).where(eq(chatMessages.id, message.id)).run();
}

export async function GET(_req: NextRequest, { params }: Ctx) {
  const id = parseId((await params).id);
  if (!id) return badRequest("ID inválido");

  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return notFound("Criação não encontrada");

  const pending = db
    .select()
    .from(versions)
    .where(and(eq(versions.creationId, id), inArray(versions.status, ["pending", "running"])))
    .all();

  const provider = getProvider();

  for (const version of pending) {
    if (!version.jobId || inFlight.has(version.id)) continue;
    inFlight.add(version.id);
    try {
      const poll = await provider.pollVideo(version.jobId);

      if (poll.status === "pending" || poll.status === "running") {
        if (version.status !== poll.status) {
          db.update(versions).set({ status: poll.status }).where(eq(versions.id, version.id)).run();
        }
        continue;
      }

      if (poll.status === "failed" || poll.urls.length === 0) {
        const reason = explainProviderError(poll.error ?? "A geração falhou no provedor.");
        db.update(versions)
          .set({ status: "failed", error: reason, costUsd: poll.costUsd })
          .where(eq(versions.id, version.id))
          .run();
        updateJobMessage(version.id, `A geração de v${version.number} falhou: ${reason}`, reason);
        continue;
      }

      const mp4 = await provider.downloadVideo(poll.urls[0]);
      const dir = creationDir(creation.projectId, id);
      const filePath = writeDataFile(`${dir}/v${version.number}.mp4`, mp4);

      const poster = await extractPoster(mp4);
      const posterPath = poster
        ? writeDataFile(`${dir}/v${version.number}.poster.jpg`, poster)
        : null;
      const seconds = await probeDuration(mp4);

      db.update(versions)
        .set({
          status: "completed",
          filePath,
          posterPath,
          costUsd: poll.costUsd,
          durationMs: Date.now() - version.createdAt,
          error: null,
        })
        .where(eq(versions.id, version.id))
        .run();

      const cost = poll.costUsd ? ` · US$ ${poll.costUsd.toFixed(4)}` : "";
      const length = seconds ? ` · ${seconds.toFixed(1)}s` : "";
      updateJobMessage(
        version.id,
        `v${version.number} ficou pronta com ${modelLabel(version.model)}${length}${cost}. Clique para carregar no palco.`,
        null,
      );

      db.update(creations)
        .set({ currentVersionId: version.id, updatedAt: Date.now() })
        .where(eq(creations.id, id))
        .run();
      db.update(projects)
        .set({ updatedAt: Date.now() })
        .where(eq(projects.id, creation.projectId))
        .run();
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      // queda de rede não pode descartar um vídeo já pago: o próximo poll tenta de novo
      if (!provider.isStub && Date.now() - version.createdAt < GIVE_UP_MS) {
        console.warn(`[status] v${version.number} ainda pendente, tentando de novo: ${reason}`);
        continue;
      }
      db.update(versions)
        .set({ status: "failed", error: reason })
        .where(eq(versions.id, version.id))
        .run();
      updateJobMessage(version.id, `A geração de v${version.number} falhou: ${reason}`, reason);
    } finally {
      inFlight.delete(version.id);
    }
  }

  return reply(id);
}
