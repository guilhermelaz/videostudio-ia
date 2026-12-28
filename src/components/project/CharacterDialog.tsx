"use client";

import { FormEvent, useRef, useState } from "react";
import type { ImageModelInfo } from "@/lib/models";
import { DEFAULT_IMAGE_MODEL } from "@/lib/models";
import styles from "./project.module.css";
import type { EntityItem, EntityRef } from "./ProjectHub";

type Props = {
  projectId: number;
  kind: "character" | "scenario";
  /** null cria; preenchido edita. */
  entity: EntityItem | null;
  defaultModel: string;
  imageModels: ImageModelInfo[];
  onClose: () => void;
  onSaved: (warning?: string) => void;
};

type Picked = { file: File; label: string; url: string };

const COPY = {
  character: {
    novo: "Novo personagem",
    editar: "Editar personagem",
    nome: "ex.: Marina, a apresentadora",
    prompt: "Cabelo castanho curto, jaqueta jeans, 30 anos, expressão confiante…",
  },
  scenario: {
    novo: "Novo cenário",
    editar: "Editar cenário",
    nome: "ex.: Estúdio noturno",
    prompt: "Estúdio com luz neon azul, mesa de madeira, janela com a cidade ao fundo…",
  },
} as const;

export function CharacterDialog({ projectId, kind, entity, imageModels, defaultModel, onClose, onSaved }: Props) {
  const base = `/api/projects/${projectId}/${kind === "character" ? "characters" : "scenarios"}`;
  const fileRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(entity?.name ?? "");
  const [prompt, setPrompt] = useState(entity?.prompt ?? "");
  const [voice, setVoice] = useState(entity?.voice ?? "");
  const [model, setModel] = useState(
    imageModels.some((m) => m.id === defaultModel)
      ? defaultModel
      : imageModels[0]?.id ?? DEFAULT_IMAGE_MODEL,
  );
  const [refs, setRefs] = useState<EntityRef[]>(entity?.refs ?? []);
  const [picked, setPicked] = useState<Picked[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState<"salvando" | "folha" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const copy = COPY[kind];

  function addFiles(list: FileList | File[] | null) {
    const images = Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) return;
    setError(null);
    setPicked((cur) => [
      ...cur,
      ...images.map((f) => ({
        file: f,
        label: f.name.replace(/\.[^.]+$/, ""),
        url: URL.createObjectURL(f),
      })),
    ]);
  }

  async function removeExistingRef(refId: number) {
    if (!entity) return;
    setRefs((list) => list.filter((r) => r.id !== refId));
    await fetch(`${base}/${entity.id}/refs/${refId}`, { method: "DELETE" }).catch(() => {});
  }

  function uploadForm(): FormData {
    const fd = new FormData();
    for (const p of picked) {
      fd.append("files", p.file);
      fd.append("labels", p.label);
    }
    return fd;
  }

  async function create() {
    const fd = uploadForm();
    fd.set("name", name.trim());
    fd.set("prompt", prompt.trim());
    fd.set("model", model);
    if (kind === "character") fd.set("voice", voice.trim());
    const res = await fetch(base, { method: "POST", body: fd });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setError(data?.error ?? "Não consegui criar. Tente novamente.");
      return;
    }
    onSaved(data?.warning);
  }

  async function update() {
    if (!entity) return;
    const res = await fetch(`${base}/${entity.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        prompt: prompt.trim(),
        ...(kind === "character" ? { voice: voice.trim() } : {}),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error ?? "Não consegui salvar as alterações.");
      return;
    }
    if (picked.length > 0) {
      const up = await fetch(`${base}/${entity.id}/refs`, { method: "POST", body: uploadForm() });
      if (!up.ok) {
        const data = await up.json().catch(() => null);
        setError(data?.error ?? "Não consegui enviar as novas referências.");
        return;
      }
    }
    onSaved();
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setError("Informe um nome.");
      return;
    }
    setError(null);
    // criar já gera a folha no servidor: a resposta demora
    setBusy(entity ? "salvando" : "folha");
    try {
      if (entity) await update();
      else await create();
    } catch {
      setError("Falha de conexão. Tente novamente.");
    } finally {
      setBusy(null);
    }
  }

  async function regenerate() {
    if (!entity || busy) return;
    setError(null);
    setBusy("folha");
    try {
      const res = await fetch(`${base}/${entity.id}/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error ?? "Não consegui regerar a folha.");
        return;
      }
      onSaved();
    } catch {
      setError("Falha de conexão. Tente novamente.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className={styles.overlay}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form className={styles.dialog} onSubmit={onSubmit}>
        <h2>{entity ? copy.editar : copy.novo}</h2>

        {entity?.sheetPath && (
          <img className={styles.sheetPreview} src={`/api/files/${entity.sheetPath}`} alt={`Folha de ${entity.name}`} />
        )}

        <div className={styles.field}>
          <label htmlFor="ent-nome">Nome</label>
          <input
            id="ent-nome"
            className={styles.input}
            autoFocus
            placeholder={copy.nome}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="ent-prompt">
            Descrição <span className={styles.optional}>(opcional)</span>
          </label>
          <textarea
            id="ent-prompt"
            className={styles.textarea}
            placeholder={copy.prompt}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        {kind === "character" && (
          <div className={styles.field}>
            <label htmlFor="ent-voz">
              Voz <span className={styles.optional}>(opcional)</span>
            </label>
            <input
              id="ent-voz"
              className={styles.input}
              placeholder="Fala rápido, engole o fim das frases, afina quando mente"
              value={voice}
              onChange={(e) => setVoice(e.target.value)}
            />
            <span className={styles.hint}>Vai em toda cena de episódio em que o personagem fala.</span>
          </div>
        )}

        {entity?.turnaroundPath && (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>Prancha de ângulos</span>
            <img className={styles.sheetPreview} src={`/api/files/${entity.turnaroundPath}`} alt={`Ângulos de ${entity.name}`} />
          </div>
        )}

        <div className={styles.field}>
          <span className={styles.fieldLabel}>Imagens de referência</span>
          <div
            className={`${styles.drop} ${dragOver ? styles.dropActive : ""}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            Arraste imagens aqui ou clique para escolher.
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {(refs.length > 0 || picked.length > 0) && (
            <div className={styles.thumbs}>
              {refs.map((r) => (
                <div key={`ref-${r.id}`} className={styles.thumbItem}>
                  <img src={`/api/files/${r.path}`} alt={r.label ?? "Referência"} />
                  <button type="button" aria-label="Remover referência" onClick={() => removeExistingRef(r.id)}>
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </div>
              ))}
              {picked.map((p, i) => (
                <div key={p.url} className={styles.thumbItem}>
                  <img src={p.url} alt={p.label} />
                  <button
                    type="button"
                    aria-label="Remover imagem"
                    onClick={() => setPicked((list) => list.filter((_, j) => j !== i))}
                  >
                    <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.field}>
          <label htmlFor="ent-modelo">Modelo da folha</label>
          <select
            id="ent-modelo"
            className={styles.select}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {imageModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} — {m.hint}
              </option>
            ))}
          </select>
        </div>

        {error && <p className={styles.error}>{error}</p>}
        {busy === "folha" && <p className={styles.warn}>Gerando folha… isso pode levar até um minuto.</p>}

        <div className={styles.actions}>
          {entity && (
            <button
              type="button"
              className={`${styles.btnGhost} ${styles.actionsSpacer}`}
              disabled={!!busy}
              onClick={regenerate}
            >
              {busy === "folha" ? "Gerando folha…" : "Regerar folha"}
            </button>
          )}
          <button type="button" className={styles.btnGhost} disabled={!!busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={!!busy}>
            {busy === "folha" ? "Gerando folha…" : busy ? "Salvando…" : entity ? "Salvar" : "Criar e gerar folha"}
          </button>
        </div>
      </form>
    </div>
  );
}
