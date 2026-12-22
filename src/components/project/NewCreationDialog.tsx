"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";
import type { ProjectRef } from "@/lib/db/schema";
import type { Catalog } from "@/lib/models";
import type { Defaults } from "@/lib/settings";
import {
  clampVideoParams,
  DEFAULT_ASPECT_RATIO,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  estimateVideoUsd,
  needsFrameChoice,
  videoNotes,
  type FrameMode,
} from "@/lib/models";
import styles from "./project.module.css";
import type { CreationItem, EntityItem } from "./ProjectHub";

export type CreationSettings = {
  model: string;
  duration: number;
  resolution: string;
  aspectRatio: string;
  generateAudio: boolean;
  seed: number | null;
  frameMode?: FrameMode;
};

type Props = {
  projectId: number;
  kind: "image" | "video";
  catalog: Catalog;
  defaults: Defaults;
  characters: EntityItem[];
  scenarios: EntityItem[];
  refs: ProjectRef[];
  /** Só as imagens do projeto, para escolher o primeiro quadro do vídeo. */
  imageCreations: CreationItem[];
  onClose: () => void;
};

const money = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function toggle(set: number[], id: number) {
  return set.includes(id) ? set.filter((x) => x !== id) : [...set, id];
}

export function NewCreationDialog({
  projectId,
  kind,
  catalog,
  defaults,
  characters,
  scenarios,
  refs,
  imageCreations,
  onClose,
}: Props) {
  const router = useRouter();

  const initial = useMemo(() => {
    if (kind === "video") {
      const m = catalog.video.find((x) => x.id === defaults.videoModel) ?? catalog.video[0];
      const clamped = m
        ? clampVideoParams(m, { duration: 5, aspectRatio: DEFAULT_ASPECT_RATIO })
        : { duration: 5, resolution: "720p", aspectRatio: DEFAULT_ASPECT_RATIO };
      return { model: m?.id ?? DEFAULT_VIDEO_MODEL, ...clamped };
    }
    const m = catalog.image.find((x) => x.id === defaults.imageModel) ?? catalog.image[0];
    return {
      model: m?.id ?? DEFAULT_IMAGE_MODEL,
      duration: 0,
      resolution: m?.resolutions.includes("2K") ? "2K" : m?.resolutions[0] ?? "",
      aspectRatio: m?.aspectRatios.includes(DEFAULT_ASPECT_RATIO)
        ? DEFAULT_ASPECT_RATIO
        : m?.aspectRatios[0] ?? DEFAULT_ASPECT_RATIO,
    };
  }, [catalog, defaults, kind]);

  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [characterIds, setCharacterIds] = useState<number[]>([]);
  const [scenarioId, setScenarioId] = useState<number | null>(null);
  const [refIds, setRefIds] = useState<number[]>([]);
  const [model, setModel] = useState(initial.model);
  const [duration, setDuration] = useState(initial.duration);
  const [resolution, setResolution] = useState(initial.resolution);
  const [aspectRatio, setAspectRatio] = useState(initial.aspectRatio);
  const [generateAudio, setGenerateAudio] = useState(false);
  const [seed, setSeed] = useState("");
  const [firstFrameVersionId, setFirstFrameVersionId] = useState<number | null>(null);
  const [frameMode, setFrameMode] = useState<FrameMode>("exact");
  const [busy, setBusy] = useState<"criando" | "gerando" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const videoModel = kind === "video" ? catalog.video.find((m) => m.id === model) ?? null : null;
  const imageModel = kind === "image" ? catalog.image.find((m) => m.id === model) ?? null : null;

  /** Trocar de modelo re-clampa duração/resolução/proporção aos limites reais dele. */
  function changeVideoModel(id: string) {
    const next = catalog.video.find((m) => m.id === id);
    setModel(id);
    if (!next) return;
    const clamped = clampVideoParams(next, { duration, resolution, aspectRatio });
    setDuration(clamped.duration);
    setResolution(clamped.resolution);
    setAspectRatio(clamped.aspectRatio);
    if (!next.seed) setSeed("");
  }

  function changeImageModel(id: string) {
    const next = catalog.image.find((m) => m.id === id);
    setModel(id);
    if (!next) return;
    if (!next.aspectRatios.includes(aspectRatio)) setAspectRatio(next.aspectRatios[0] ?? DEFAULT_ASPECT_RATIO);
    if (!next.resolutions.includes(resolution)) setResolution(next.resolutions[0] ?? "");
  }

  const estimate = videoModel ? estimateVideoUsd(videoModel, resolution, duration) : null;
  const hasFrame = firstFrameVersionId !== null;
  const refCount = characterIds.length + (scenarioId ? 1 : 0) + refIds.length;
  const notes = videoModel
    ? videoNotes(videoModel, {
        hasFrame,
        refs: refCount,
        characters: characterIds.length,
        frameMode,
      })
    : [];

  const firstFrameOptions = imageCreations.filter(
    (c) => c.currentVersion?.status === "completed" && c.currentVersion.filePath,
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) {
      setError("Dê um nome para esta criação.");
      return;
    }
    setError(null);
    setBusy("criando");

    const settings: CreationSettings = {
      model,
      duration: kind === "video" ? duration : 0,
      resolution,
      aspectRatio,
      generateAudio:
        kind === "video" && (videoModel?.audio === "always" || generateAudio),
      seed: kind === "video" && seed.trim() ? Number(seed) : null,
      frameMode: kind === "video" ? frameMode : undefined,
    };

    try {
      const res = await fetch(`/api/projects/${projectId}/creations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          name: name.trim(),
          prompt: prompt.trim() || undefined,
          settings,
          characterIds,
          scenarioIds: scenarioId ? [scenarioId] : [],
          refIds,
          firstFrameVersionId: kind === "video" ? firstFrameVersionId : null,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.creation?.id) {
        setError(data?.error ?? "Não consegui criar. Tente novamente.");
        setBusy(null);
        return;
      }

      const id: number = data.creation.id;
      if (prompt.trim()) {
        setBusy("gerando");
        await fetch(`/api/creations/${id}/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt: prompt.trim(), settings }),
        }).catch(() => null);
      }
      router.push(`/criacao/${id}`);
    } catch {
      setError("Falha de conexão. Tente novamente.");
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
      <form className={`${styles.dialog} ${styles.dialogWide}`} onSubmit={onSubmit}>
        <h2>{kind === "video" ? "Novo vídeo" : "Nova imagem"}</h2>

        <div className={styles.field}>
          <label htmlFor="cri-nome">Nome</label>
          <input
            id="cri-nome"
            className={styles.input}
            autoFocus
            placeholder={kind === "video" ? "ex.: Cena 3 — chegada ao estúdio" : "ex.: Pôster de abertura"}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className={styles.field}>
          <label htmlFor="cri-prompt">
            Prompt inicial <span className={styles.optional}>(opcional)</span>
          </label>
          <textarea
            id="cri-prompt"
            className={styles.textarea}
            placeholder="Descreva a cena. Se deixar em branco, a criação abre vazia e você conversa com a IA lá dentro."
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>

        {characters.length > 0 && (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>Personagens</span>
            <div className={styles.chips} role="group" aria-label="Personagens desta criação">
              {characters.map((c) => {
                const on = characterIds.includes(c.id);
                const thumb = c.sheetPath ?? c.refs[0]?.path ?? null;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    className={`${styles.chip} ${on ? styles.chipOn : ""}`}
                    onClick={() => setCharacterIds((cur) => toggle(cur, c.id))}
                  >
                    {thumb ? <img src={`/api/files/${thumb}`} alt="" /> : <span className={styles.chipDot} />}
                    <span>{c.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {scenarios.length > 0 && (
          <div className={styles.field}>
            <label htmlFor="cri-cenario">
              Cenário <span className={styles.optional}>(opcional)</span>
            </label>
            <select
              id="cri-cenario"
              className={styles.select}
              value={scenarioId ?? ""}
              onChange={(e) => setScenarioId(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Nenhum</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>
        )}

        {refs.length > 0 && (
          <div className={styles.field}>
            <span className={styles.fieldLabel}>
              Imagens de apoio <span className={styles.optional}>(opcional)</span>
            </span>
            <div className={styles.chips} role="group" aria-label="Imagens de apoio desta criação">
              {refs.map((r) => {
                const on = refIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={on}
                    className={`${styles.chip} ${on ? styles.chipOn : ""}`}
                    onClick={() => setRefIds((cur) => toggle(cur, r.id))}
                  >
                    <img src={`/api/files/${r.path}`} alt="" />
                    <span>{r.label || `ref ${r.id}`}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {kind === "video" ? (
          <>
            <div className={styles.field}>
              <label htmlFor="cri-modelo">Modelo</label>
              <select
                id="cri-modelo"
                className={styles.select}
                value={model}
                onChange={(e) => changeVideoModel(e.target.value)}
              >
                {catalog.video.map((m) => (
                  <option key={m.id} value={m.id}>{m.label} — {m.hint}</option>
                ))}
              </select>
            </div>

            <div className={styles.rowThree}>
              <div className={styles.field}>
                <label htmlFor="cri-duracao">Duração</label>
                <select
                  id="cri-duracao"
                  className={styles.select}
                  value={duration}
                  onChange={(e) => setDuration(Number(e.target.value))}
                >
                  {(videoModel?.durations ?? [duration]).map((d) => (
                    <option key={d} value={d}>{d}s</option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="cri-resolucao">Resolução</label>
                <select
                  id="cri-resolucao"
                  className={styles.select}
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                >
                  {(videoModel?.resolutions ?? [resolution]).map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div className={styles.field}>
                <label htmlFor="cri-proporcao">Proporção</label>
                <select
                  id="cri-proporcao"
                  className={styles.select}
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                >
                  {(videoModel?.aspectRatios ?? [aspectRatio]).map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className={styles.row}>
              {videoModel?.audio === "always" && (
                <p className={styles.hint}>Este modelo sempre gera áudio.</p>
              )}
              {videoModel?.audio === "optional" && (
                <label className={styles.check}>
                  <input
                    type="checkbox"
                    checked={generateAudio}
                    onChange={(e) => setGenerateAudio(e.target.checked)}
                  />
                  Gerar áudio
                </label>
              )}
              {videoModel?.seed && (
                <div className={styles.field}>
                  <label htmlFor="cri-seed">
                    Seed <span className={styles.optional}>(opcional)</span>
                  </label>
                  <input
                    id="cri-seed"
                    className={styles.input}
                    inputMode="numeric"
                    placeholder="aleatória"
                    value={seed}
                    onChange={(e) => setSeed(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor="cri-frame">Primeiro quadro</label>
              <select
                id="cri-frame"
                className={styles.select}
                value={firstFrameVersionId ?? ""}
                onChange={(e) => setFirstFrameVersionId(e.target.value ? Number(e.target.value) : null)}
              >
                <option value="">Nenhum</option>
                {firstFrameOptions.map((c) => (
                  <option key={c.id} value={c.currentVersion!.id}>
                    {c.name} (v{c.currentVersion!.number})
                  </option>
                ))}
              </select>
              {firstFrameOptions.length === 0 && (
                <p className={styles.hint}>Gere uma imagem no projeto para usá-la como primeiro quadro.</p>
              )}
            </div>

            {videoModel && needsFrameChoice(videoModel, hasFrame, refCount) && (
              <div className={styles.field}>
                <label htmlFor="cri-frame-mode">Como usar o primeiro quadro</label>
                <select
                  id="cri-frame-mode"
                  className={styles.select}
                  value={frameMode}
                  onChange={(e) => setFrameMode(e.target.value === "reference" ? "reference" : "exact")}
                >
                  <option value="exact">Exato, sem as referências</option>
                  <option value="reference">Aproximado, junto com as referências</option>
                </select>
              </div>
            )}

            {notes.map((note) => (
              <p key={note} className={styles.hint}>{note}</p>
            ))}

            {estimate !== null && (
              <div className={styles.estimate}>
                <span className={styles.estimateValue}>~US$ {money.format(estimate)}</span>
                <span className={styles.estimateNote}>
                  estimativa · {duration}s em {resolution}
                </span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className={styles.field}>
              <label htmlFor="cri-modelo-img">Modelo</label>
              <select
                id="cri-modelo-img"
                className={styles.select}
                value={model}
                onChange={(e) => changeImageModel(e.target.value)}
              >
                {catalog.image.map((m) => (
                  <option key={m.id} value={m.id}>{m.label} — {m.hint}</option>
                ))}
              </select>
            </div>
            <div className={styles.row}>
              <div className={styles.field}>
                <label htmlFor="cri-proporcao-img">Proporção</label>
                <select
                  id="cri-proporcao-img"
                  className={styles.select}
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value)}
                >
                  {(imageModel?.aspectRatios ?? [aspectRatio]).map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>
              {(imageModel?.resolutions.length ?? 0) > 0 && (
                <div className={styles.field}>
                  <label htmlFor="cri-resolucao-img">Resolução</label>
                  <select
                    id="cri-resolucao-img"
                    className={styles.select}
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                  >
                    {(imageModel?.resolutions ?? []).map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </>
        )}

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.actions}>
          <button type="button" className={styles.btnGhost} disabled={!!busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={!!busy}>
            {busy === "gerando" ? "Enviando prompt…" : busy ? "Criando…" : prompt.trim() ? "Criar e gerar" : "Criar"}
          </button>
        </div>
      </form>
    </div>
  );
}
