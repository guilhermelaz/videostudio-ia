import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { projects } from "@/lib/db/schema";
import {
  addRefs,
  createEntity,
  deleteEntity,
  deleteRef,
  generateSheet,
  generateTurnaround,
  getEntity,
  listEntities,
  normalizeUpload,
  setEntityApproval,
  updateEntity,
  type EntityKind,
} from "@/lib/entities";
import { badRequest, fileLabel, formFiles, formLabels, notFound, parseId, serverError } from "./http";

/**
 * Personagens e cenários têm exatamente o mesmo ciclo de vida, então as rotas
 * dos dois são geradas a partir daqui — os arquivos em `app/api/...` só ligam
 * o `kind` correspondente.
 */


type ProjectCtx = { params: Promise<{ id: string }> };
type ItemCtx = { params: Promise<{ id: string; cid: string }> };
type RefCtx = { params: Promise<{ id: string; cid: string; refId: string }> };

const NOUN: Record<EntityKind, string> = { character: "Personagem", scenario: "Cenário" };

function projectExists(id: number): boolean {
  return Boolean(getDb().select().from(projects).where(eq(projects.id, id)).get());
}

/** Confere que a entidade existe E pertence ao projeto da URL. */
function owned(kind: EntityKind, projectId: number, entityId: number) {
  const entity = getEntity(kind, entityId);
  return entity && entity.projectId === projectId ? entity : null;
}

export function collectionHandlers(kind: EntityKind) {
  async function GET(_req: NextRequest, { params }: ProjectCtx) {
    const projectId = parseId((await params).id);
    if (!projectId) return badRequest("ID inválido");
    return NextResponse.json(listEntities(kind, projectId));
  }

  async function POST(req: NextRequest, { params }: ProjectCtx) {
    const projectId = parseId((await params).id);
    if (!projectId) return badRequest("ID inválido");
    if (!projectExists(projectId)) return notFound("Projeto não encontrado");

    const form = await req.formData().catch(() => null);
    if (!form) return badRequest("Envio inválido.");

    const name = String(form.get("name") ?? "").trim();
    if (!name) return badRequest(`Dê um nome ao ${NOUN[kind].toLowerCase()}.`);
    const prompt = String(form.get("prompt") ?? "").trim() || null;
    const voice = String(form.get("voice") ?? "").trim() || null;
    const model = String(form.get("model") ?? "").trim() || null;
    const shouldGenerate = String(form.get("generate") ?? "1") !== "0";

    const files = formFiles(form, "files");
    const labels = formLabels(form, "labels");

    const normalized: { buffer: Buffer; label: string | null }[] = [];
    for (const [i, file] of files.entries()) {
      try {
        normalized.push({
          buffer: await normalizeUpload(Buffer.from(await file.arrayBuffer())),
          label: fileLabel(file, labels[i]),
        });
      } catch {
        // anexo inválido não derruba a criação inteira
      }
    }

    if (normalized.length === 0 && !prompt) {
      return badRequest(
        `Envie ao menos uma imagem de referência ou escreva a descrição do ${NOUN[kind].toLowerCase()}.`,
      );
    }

    const row = createEntity(kind, projectId, { name, prompt, voice, files: normalized });

    let warning: string | undefined;
    if (shouldGenerate) {
      try {
        await generateSheet(kind, row.id, { model });
      } catch (e) {
        // a entidade fica criada mesmo assim: as refs já valem, e dá pra regerar depois
        warning = `${NOUN[kind]} criado, mas a folha não foi gerada: ${
          e instanceof Error ? e.message : e
        }`;
      }
    }

    return NextResponse.json({ [kind]: getEntity(kind, row.id), warning }, { status: 201 });
  }

  return { GET, POST };
}

export function itemHandlers(kind: EntityKind) {
  async function PATCH(req: NextRequest, { params }: ItemCtx) {
    const { id, cid } = await params;
    const projectId = parseId(id);
    const entityId = parseId(cid);
    if (!projectId || !entityId) return badRequest("ID inválido");
    if (!owned(kind, projectId, entityId)) return notFound(`${NOUN[kind]} não encontrado`);

    const body = await req.json().catch(() => ({}));
    if (typeof body.approved === "boolean") {
      if (!setEntityApproval(kind, entityId, body.approved)) {
        return badRequest("Gere a folha antes de aprovar.");
      }
      return NextResponse.json({ [kind]: getEntity(kind, entityId) });
    }
    const updates: { name?: string; prompt?: string | null; voice?: string | null } = {};
    if (typeof body.name === "string") updates.name = body.name;
    if (typeof body.prompt === "string" || body.prompt === null) updates.prompt = body.prompt;
    if (typeof body.voice === "string") updates.voice = body.voice.trim() || null;
    if (Object.keys(updates).length === 0) return badRequest("Nada para atualizar");

    updateEntity(kind, entityId, updates);
    return NextResponse.json({ [kind]: getEntity(kind, entityId) });
  }

  async function DELETE(_req: NextRequest, { params }: ItemCtx) {
    const { id, cid } = await params;
    const projectId = parseId(id);
    const entityId = parseId(cid);
    if (!projectId || !entityId) return badRequest("ID inválido");
    if (!owned(kind, projectId, entityId)) return notFound(`${NOUN[kind]} não encontrado`);

    deleteEntity(kind, entityId);
    return NextResponse.json({ ok: true });
  }

  return { PATCH, DELETE };
}

export function regenerateHandler(kind: EntityKind) {
  async function POST(req: NextRequest, { params }: ItemCtx) {
    const { id, cid } = await params;
    const projectId = parseId(id);
    const entityId = parseId(cid);
    if (!projectId || !entityId) return badRequest("ID inválido");
    if (!owned(kind, projectId, entityId)) return notFound(`${NOUN[kind]} não encontrado`);

    const body = await req.json().catch(() => ({}));
    try {
      const model = typeof body?.model === "string" ? body.model : null;
      const { costUsd } =
        kind === "character" && body?.angulos === true
          ? await generateTurnaround(entityId, { model })
          : await generateSheet(kind, entityId, { model });
      return NextResponse.json({ [kind]: getEntity(kind, entityId), costUsd });
    } catch (e) {
      return serverError(e, "Não consegui gerar a folha");
    }
  }

  return { POST };
}

export function refsHandlers(kind: EntityKind) {
  async function POST(req: NextRequest, { params }: ItemCtx) {
    const { id, cid } = await params;
    const projectId = parseId(id);
    const entityId = parseId(cid);
    if (!projectId || !entityId) return badRequest("ID inválido");
    if (!owned(kind, projectId, entityId)) return notFound(`${NOUN[kind]} não encontrado`);

    const form = await req.formData().catch(() => null);
    if (!form) return badRequest("Envio inválido.");
    const files = formFiles(form, "files");
    const labels = formLabels(form, "labels");

    const normalized: { buffer: Buffer; label: string | null }[] = [];
    for (const [i, file] of files.entries()) {
      try {
        normalized.push({
          buffer: await normalizeUpload(Buffer.from(await file.arrayBuffer())),
          label: fileLabel(file, labels[i]),
        });
      } catch {
        // idem: ignora anexo inválido
      }
    }
    if (normalized.length === 0) return badRequest("Nenhuma imagem válida enviada.");

    return NextResponse.json({ refs: addRefs(kind, entityId, projectId, normalized) }, { status: 201 });
  }

  return { POST };
}

export function refItemHandlers(kind: EntityKind) {
  async function DELETE(_req: NextRequest, { params }: RefCtx) {
    const { id, cid, refId } = await params;
    const projectId = parseId(id);
    const entityId = parseId(cid);
    const ref = parseId(refId);
    if (!projectId || !entityId || !ref) return badRequest("ID inválido");
    if (!owned(kind, projectId, entityId)) return notFound(`${NOUN[kind]} não encontrado`);

    if (!deleteRef(kind, ref)) return notFound("Referência não encontrada");
    return NextResponse.json({ ok: true });
  }

  return { DELETE };
}
