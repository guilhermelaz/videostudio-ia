import { and, asc, eq, inArray } from "drizzle-orm";
import { creationDir } from "./creation";
import { getDb } from "./db/client";
import { chatMessages, creations, projects, versions } from "./db/schema";
import { modelLabel } from "./models";
import { explainProviderError } from "./provider-errors";
import { getProvider } from "./providers";
import { writeDataFile } from "./storage";
import { extractPoster, probeDuration } from "./video";

/** Depois disso um job que só dá erro de rede é dado como perdido. */
const GIVE_UP_MS = 2 * 60 * 60 * 1000;

/**
 * O cliente faz poll a cada 10s e vários polls podem se cruzar; sem isso o mesmo
 * job seria baixado duas vezes e gravaria o arquivo em paralelo.
 */
const globalForLocks = globalThis as unknown as { __videoLocks?: Set<number> };
const inFlight = (globalForLocks.__videoLocks ??= new Set<number>());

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

/** Consulta o provedor e baixa o que ficou pronto nos vídeos pendentes de uma criação. */
export async function advanceCreation(id: number): Promise<void> {
  const db = getDb();
  const creation = db.select().from(creations).where(eq(creations.id, id)).get();
  if (!creation) return;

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
      // queda de rede na consulta ou no download não perde um vídeo já pago: tenta de novo
      if (!provider.isStub && Date.now() - version.createdAt < GIVE_UP_MS) {
        console.warn(`[jobs] v${version.number} da criação ${id}: ${reason}; nova tentativa no próximo poll.`);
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
}
