import { and, desc, eq, gt, inArray } from "drizzle-orm";
import { getDb } from "./db/client";
import { agentSpend, characters, projects, scenarios, versions } from "./db/schema";
import { estimateVideoUsd, type VideoModelInfo } from "./models";

export class BudgetError extends Error {}

/** Valores médios por imagem, usados até existir histórico real do modelo. */
const IMAGE_FALLBACK_USD: Record<string, number> = {
  "google/gemini-3.1-flash-image": 0.1,
  "google/gemini-3-pro-image": 0.15,
  "google/gemini-3.1-flash-lite-image": 0.05,
  "openai/gpt-image-2": 0.09,
};
const IMAGE_UNKNOWN_USD = 0.12;

/** A OpenRouter cobra imagem por token, então a melhor estimativa é o que já foi pago. */
export function estimateImageUsd(modelId: string): number {
  const rows = getDb()
    .select({ cost: versions.costUsd })
    .from(versions)
    .where(and(eq(versions.model, modelId), eq(versions.kind, "image"), gt(versions.costUsd, 0)))
    .orderBy(desc(versions.id))
    .limit(20)
    .all();
  if (rows.length >= 3) {
    // o maior dos recentes: teto de gasto não pode ser furado por uma média otimista
    return Math.max(...rows.map((r) => r.cost ?? 0));
  }
  return IMAGE_FALLBACK_USD[modelId] ?? IMAGE_UNKNOWN_USD;
}

/** Como `estimateVideoUsd`, mas recusa preço desconhecido: o teto dos agentes depende dele. */
export function videoCostUsd(
  model: VideoModelInfo,
  opts: { duration: number; resolution: string },
): number {
  const usd = estimateVideoUsd(model, opts.resolution, opts.duration);
  if (usd === null) {
    throw new BudgetError(`Não sei o preço do ${model.label} em ${opts.resolution}. Escolha outra resolução ou outro modelo.`);
  }
  return usd;
}

/** Quanto os agentes já comprometeram: custo real quando existe, senão a estimativa. */
export function agentBudget(projectId: number) {
  const db = getDb();
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  const limit = project?.agentBudgetUsd ?? 0;
  const rows = db.select().from(agentSpend).where(eq(agentSpend.projectId, projectId)).all();
  const ids = rows.map((r) => r.versionId).filter((n): n is number => n !== null);
  const versionRows = ids.length
    ? db.select().from(versions).where(inArray(versions.id, ids)).all()
    : [];
  const byId = new Map(versionRows.map((v) => [v.id, v]));

  const spent = rows.reduce((sum, row) => {
    const version = row.versionId ? byId.get(row.versionId) : undefined;
    if (version) {
      if (version.status === "failed") return sum + (version.costUsd ?? 0);
      return sum + (version.costUsd ?? row.estimatedUsd);
    }
    if (row.status === "failed") return sum + (row.actualUsd ?? 0);
    return sum + (row.actualUsd ?? row.estimatedUsd);
  }, 0);

  return { limit, spent, remaining: Math.max(0, limit - spent) };
}

/** Reserva o valor ou recusa. É síncrono de propósito: dois pedidos não passam juntos. */
export function reserveAgentSpend(input: {
  projectId: number;
  episodeId?: number | null;
  label: string;
  estimatedUsd: number;
}): number {
  const { limit, spent } = agentBudget(input.projectId);
  if (spent + input.estimatedUsd > limit + 1e-9) {
    throw new BudgetError(
      `Isso custaria ~US$ ${input.estimatedUsd.toFixed(2)} e passaria do teto dos agentes neste projeto ` +
        `(US$ ${spent.toFixed(2)} usados de US$ ${limit.toFixed(2)}). ` +
        "Só a pessoa pode aumentar o teto, na página do episódio.",
    );
  }
  return getDb()
    .insert(agentSpend)
    .values({
      projectId: input.projectId,
      episodeId: input.episodeId ?? null,
      label: input.label,
      estimatedUsd: input.estimatedUsd,
      createdAt: Date.now(),
    })
    .returning()
    .get().id;
}

export function settleAgentSpend(
  id: number,
  outcome: { versionId?: number | null; actualUsd?: number | null; failed?: boolean },
) {
  getDb()
    .update(agentSpend)
    .set({
      status: outcome.failed ? "failed" : "done",
      versionId: outcome.versionId ?? null,
      actualUsd: outcome.actualUsd ?? null,
    })
    .where(eq(agentSpend.id, id))
    .run();
}

/** Confere que a entidade existe antes de reservar gasto para ela. */
export function entityProjectId(kind: "character" | "scenario", id: number): number | null {
  const table = kind === "character" ? characters : scenarios;
  return getDb().select().from(table).where(eq(table.id, id)).get()?.projectId ?? null;
}
