"use client";

import { useEffect, useRef, useState } from "react";
// só o tipo: `@/lib/creation` é server-only, o import some na compilação
import type { CreationSettings } from "@/lib/creation";
import type {
  Character,
  CharacterRef,
  ChatMessage,
  ProjectRef,
  Scenario,
  ScenarioRef,
  Version,
} from "@/lib/db/schema";
import {
  clampVideoParams,
  DEFAULT_ASPECT_RATIO,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  estimateVideoUsd,
  needsFrameChoice,
  videoNotes,
  type Catalog,
} from "@/lib/models";
import { relTime } from "@/lib/time";
import styles from "./editor.module.css";

export type CharacterWithRefs = Character & { refs: CharacterRef[] };
export type ScenarioWithRefs = Scenario & { refs: ScenarioRef[] };

/**
 * Nenhum formulário inventa opção: tudo sai do catálogo do modelo escolhido.
 * Ao trocar de modelo os valores antigos são re-clampados para o que ele aceita —
 * combinação inválida volta 400 da API.
 */
export function clampSettings(
  kind: "image" | "video",
  catalog: Catalog,
  raw: Partial<CreationSettings> | null | undefined,
): CreationSettings {
  if (kind === "video") {
    const model =
      catalog.video.find((m) => m.id === raw?.model) ??
      catalog.video.find((m) => m.id === DEFAULT_VIDEO_MODEL) ??
      catalog.video[0];
    if (!model) {
      return {
        model: raw?.model ?? DEFAULT_VIDEO_MODEL,
        duration: raw?.duration ?? 5,
        resolution: raw?.resolution ?? "720p",
        aspectRatio: raw?.aspectRatio ?? DEFAULT_ASPECT_RATIO,
        generateAudio: raw?.generateAudio ?? true,
        seed: raw?.seed ?? null,
      };
    }
    const { duration, resolution, aspectRatio } = clampVideoParams(model, {
      duration: raw?.duration,
      resolution: raw?.resolution,
      aspectRatio: raw?.aspectRatio,
    });
    return {
      model: model.id,
      duration,
      resolution,
      aspectRatio,
      generateAudio: model.audio === "optional" ? raw?.generateAudio ?? true : model.audio === "always",
      seed: model.seed ? raw?.seed ?? null : null,
      frameMode: raw?.frameMode ?? "exact",
    };
  }

  const model =
    catalog.image.find((m) => m.id === raw?.model) ??
    catalog.image.find((m) => m.id === DEFAULT_IMAGE_MODEL) ??
    catalog.image[0];
  const aspectRatios = model?.aspectRatios ?? [DEFAULT_ASPECT_RATIO];
  const resolutions = model?.resolutions ?? [];
  const aspectRatio =
    raw?.aspectRatio && aspectRatios.includes(raw.aspectRatio)
      ? raw.aspectRatio
      : aspectRatios.includes(DEFAULT_ASPECT_RATIO)
        ? DEFAULT_ASPECT_RATIO
        : aspectRatios[0] ?? DEFAULT_ASPECT_RATIO;
  const resolution =
    raw?.resolution && resolutions.includes(raw.resolution)
      ? raw.resolution
      : resolutions[0] ?? "";
  return {
    model: model?.id ?? raw?.model ?? DEFAULT_IMAGE_MODEL,
    duration: 0,
    resolution,
    aspectRatio,
    generateAudio: false,
    seed: null,
  };
}

const SPARKLE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
    <path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8L18 16z" />
  </svg>
);

const ICON_CAMERA = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="7" width="13" height="10" rx="2" /><path d="M15 11l6-3v8l-6-3z" /></svg>
);
const ICON_MOTION = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 8h10M4 12h14M4 16h8" /></svg>
);
const ICON_CLOCK = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" strokeLinecap="round" /></svg>
);
const ICON_SCENE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 15l5-4 4 3 3-2 6 4" /></svg>
);
const ICON_POSE = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="6" r="2.5" /><path d="M12 9v6m0 0l-3 5m3-5l3 5M8 12h8" strokeLinecap="round" /></svg>
);
const ICON_LIGHT = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="4" /><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10l1.4 1.4m0-12.8l-1.4 1.4m-10 10l-1.4 1.4" strokeLinecap="round" /></svg>
);
const ICON_ZOOM = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="6" /><path d="M20 20l-4.5-4.5M9 11h4" strokeLinecap="round" /></svg>
);

type Chip = { label: string; prompt: string; icon: React.ReactNode };

const VIDEO_CHIPS: Chip[] = [
  { label: "Câmera se aproxima", prompt: "A câmera se aproxima lentamente do personagem", icon: ICON_ZOOM },
  { label: "Câmera afasta", prompt: "A câmera se afasta, revelando o ambiente ao redor", icon: ICON_CAMERA },
  { label: "Mais ação", prompt: "Deixe a cena com mais ação e movimento", icon: ICON_MOTION },
  { label: "Câmera lenta", prompt: "Refaça a cena em câmera lenta", icon: ICON_CLOCK },
  { label: "Trocar ângulo", prompt: "Troque o ângulo da câmera para: ", icon: ICON_SCENE },
];

const IMAGE_CHIPS: Chip[] = [
  { label: "Trocar cenário", prompt: "Troque o cenário para: ", icon: ICON_SCENE },
  { label: "Mudar pose", prompt: "Mude a pose do personagem", icon: ICON_POSE },
  { label: "Mudar iluminação", prompt: "Mude a iluminação da cena", icon: ICON_LIGHT },
  { label: "Aproximar", prompt: "Aproxime o enquadramento no personagem", icon: ICON_ZOOM },
];

const PLAY = (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7V5z" /></svg>
);

/** Estimativa é orientação, não fatura: duas casas bastam. */
function formatEstimate(usd: number): string {
  return `~US$ ${usd.toFixed(2).replace(".", ",")} (estimativa)`;
}

export type LinkSelection = {
  characterIds: number[];
  scenarioIds: number[];
  refIds: number[];
};

/** Imagem anexada na mensagem: vai como referência só desta geração. */
export type ChatAttachment = { dataUrl: string; name: string | null };

const MAX_ATTACHMENTS = 6;

/** Redimensiona no cliente para a mesma escala que a API usa — payload pequeno. */
async function fileToAttachment(file: File): Promise<ChatAttachment | null> {
  if (!file.type.startsWith("image/")) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("imagem inválida"));
      el.src = url;
    });
    const scale = Math.min(1, 1536 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, w, h);
    // PNG preserva transparência; o resto vira JPEG para o payload ficar leve
    const dataUrl =
      file.type === "image/png"
        ? canvas.toDataURL("image/png")
        : canvas.toDataURL("image/jpeg", 0.9);
    const name = file.name ? file.name.replace(/\.[a-z0-9]+$/i, "").trim() : "";
    return { dataUrl, name: name || null };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

type Props = {
  kind: "image" | "video";
  messages: ChatMessage[];
  versionsById: Map<number, Version>;
  currentNumber: number | null;
  sending: boolean;
  generating: boolean;
  onSend: (text: string, attachments: ChatAttachment[]) => void;
  onLoadVersion: (v: Version) => void;

  catalog: Catalog;
  settings: CreationSettings;
  onSettingsChange: (s: CreationSettings) => void;

  characters: CharacterWithRefs[];
  scenarios: ScenarioWithRefs[];
  refs: ProjectRef[];
  selection: LinkSelection;
  onSelectionChange: (next: LinkSelection) => void;

  frameChip: string | null;
  /** A criação tem um primeiro quadro fixo, escolhido quando foi criada. */
  hasLinkedFrame: boolean;
  onClearFrame: () => void;
};

export function ChatPanel({
  kind, messages, versionsById, currentNumber, sending, generating, onSend, onLoadVersion,
  catalog, settings, onSettingsChange,
  characters, scenarios, refs, selection, onSelectionChange,
  frameChip, hasLinkedFrame, onClearFrame,
}: Props) {
  const [input, setInput] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const threadRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const isVideo = kind === "video";
  const videoModel = catalog.video.find((m) => m.id === settings.model) ?? null;
  const imageModel = catalog.image.find((m) => m.id === settings.model) ?? null;

  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, sending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(140, el.scrollHeight) + "px";
  }, [input]);

  function send(text: string) {
    const t = text.trim();
    if (!t || sending) return;
    setInput("");
    setAttachments([]);
    onSend(t, attachments);
  }

  async function addFiles(files: Iterable<File>) {
    const converted = await Promise.all([...files].map(fileToAttachment));
    const valid = converted.filter((a): a is ChatAttachment => Boolean(a));
    if (valid.length === 0) return;
    setAttachments((prev) => [...prev, ...valid].slice(0, MAX_ATTACHMENTS));
  }

  function onPaste(e: React.ClipboardEvent) {
    const files = [...e.clipboardData.items]
      .filter((i) => i.kind === "file" && i.type.startsWith("image/"))
      .map((i) => i.getAsFile())
      .filter((f): f is File => Boolean(f));
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(files);
  }

  function chipClick(prompt: string) {
    if (prompt.endsWith(": ")) {
      setInput(prompt);
      textareaRef.current?.focus();
    } else {
      send(prompt);
    }
  }

  function patch(next: Partial<CreationSettings>) {
    onSettingsChange(clampSettings(kind, catalog, { ...settings, ...next }));
  }

  const linkedCharacters = selection.characterIds
    .map((id) => characters.find((c) => c.id === id))
    .filter((c): c is CharacterWithRefs => Boolean(c));
  const linkedScenarios = selection.scenarioIds
    .map((id) => scenarios.find((s) => s.id === id))
    .filter((s): s is ScenarioWithRefs => Boolean(s));
  const linkedRefs = selection.refIds
    .map((id) => refs.find((r) => r.id === id))
    .filter((r): r is ProjectRef => Boolean(r));

  const availableCharacters = characters.filter((c) => !selection.characterIds.includes(c.id));
  const availableScenarios = scenarios.filter((s) => !selection.scenarioIds.includes(s.id));
  const availableRefs = refs.filter((r) => !selection.refIds.includes(r.id));
  const nothingToLink =
    availableCharacters.length + availableScenarios.length + availableRefs.length === 0;

  const chips = isVideo ? VIDEO_CHIPS : IMAGE_CHIPS;
  const estimate = videoModel
    ? estimateVideoUsd(videoModel, settings.resolution, settings.duration)
    : null;
  const hasFrame = Boolean(frameChip) || hasLinkedFrame;
  const refCount =
    linkedCharacters.length + linkedScenarios.length + linkedRefs.length + attachments.length;
  const notes = videoModel
    ? videoNotes(videoModel, {
        hasFrame,
        refs: refCount,
        characters: linkedCharacters.length,
        frameMode: settings.frameMode,
      })
    : [];

  return (
    <aside className={styles.chat}>
      <div className={styles.chatHead}>
        <div className={styles.aiAvatar}>{SPARKLE}</div>
        <div style={{ flex: 1 }}>
          <h3>{isVideo ? "Assistente de vídeo" : "Assistente de imagem"}</h3>
          <div className={styles.status}>
            <span className={styles.pulse} />
            {sending || generating ? "gerando…" : `editando · v${currentNumber ?? "?"}`}
          </div>
        </div>
      </div>

      <div className={styles.chatThread} ref={threadRef}>
        {messages.map((m, i) => {
          const version = m.versionId ? versionsById.get(m.versionId) : undefined;
          const running = version?.status === "pending" || version?.status === "running";
          const poster = version?.kind === "video" ? version.posterPath : version?.filePath;
          return (
            <div key={m.id ?? `tmp-${i}`} className={`${styles.msg} ${m.role === "user" ? styles.msgUser : styles.msgAi}`}>
              <div className={styles.avatar}>{m.role === "user" ? "Eu" : SPARKLE}</div>
              <div>
                <div className={`${styles.bubble} ${m.error ? styles.bubbleError : ""}`}>{m.content}</div>
                {version && (
                  running ? (
                    <div className={styles.vthumbPending}>
                      <span className={styles.typing}><span /><span /><span /></span>
                      gerando…
                    </div>
                  ) : (
                    <div
                      className={styles.vthumb}
                      role="button"
                      tabIndex={0}
                      onClick={() => onLoadVersion(version)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onLoadVersion(version);
                        }
                      }}
                    >
                      {poster && <img src={`/api/files/${poster}`} alt={`v${version.number}`} />}
                      {version.kind === "video" && <span className={styles.playBadge}>{PLAY}</span>}
                      <span className={styles.vtag}>v{version.number} · {version.label ?? "gerada"}</span>
                      <div className={styles.vactions}><span>Carregar no palco</span></div>
                    </div>
                  )
                )}
                <div className={styles.ts}>
                  {relTime(m.createdAt)}
                  {version?.durationMs ? ` · ${Math.round(version.durationMs / 1000)}s` : ""}
                </div>
              </div>
            </div>
          );
        })}

        {sending && (
          <div className={`${styles.msg} ${styles.msgAi}`}>
            <div className={styles.avatar}>{SPARKLE}</div>
            <div className={styles.bubble}>
              <div className={styles.typing}><span /><span /><span /></div>
            </div>
          </div>
        )}
      </div>

      <div className={styles.quickchips}>
        {chips.map((c) => (
          <button key={c.label} className={styles.chip} type="button" onClick={() => chipClick(c.prompt)}>
            {c.icon}
            {c.label}
          </button>
        ))}
      </div>

      {/* contexto: o que entra como referência em toda geração desta criação */}
      <div className={styles.ctxRow}>
        <div className={styles.ctxHead}>
          <span>Contexto da cena</span>
          <button type="button" onClick={() => setAddOpen((o) => !o)} aria-expanded={addOpen}>
            <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            vincular
          </button>
        </div>

        {linkedCharacters.length + linkedScenarios.length + linkedRefs.length === 0 ? (
          <p className={styles.refsEmpty}>
            Vincule personagens, um cenário e imagens de apoio — eles entram como referência
            em toda geração desta criação.
          </p>
        ) : (
          <div className={styles.ctxList}>
            {linkedCharacters.map((c) => (
              <ContextChip
                key={`c-${c.id}`}
                image={c.sheetPath ?? c.refs[0]?.path ?? null}
                title={c.name}
                tag="personagem"
                onRemove={() =>
                  onSelectionChange({
                    ...selection,
                    characterIds: selection.characterIds.filter((id) => id !== c.id),
                  })
                }
              />
            ))}
            {linkedScenarios.map((s) => (
              <ContextChip
                key={`s-${s.id}`}
                image={s.sheetPath ?? s.refs[0]?.path ?? null}
                title={s.name}
                tag="cenário"
                onRemove={() =>
                  onSelectionChange({
                    ...selection,
                    scenarioIds: selection.scenarioIds.filter((id) => id !== s.id),
                  })
                }
              />
            ))}
            {linkedRefs.map((r) => (
              <ContextChip
                key={`r-${r.id}`}
                image={r.path}
                title={r.label ?? "referência"}
                tag="apoio"
                onRemove={() =>
                  onSelectionChange({
                    ...selection,
                    refIds: selection.refIds.filter((id) => id !== r.id),
                  })
                }
              />
            ))}
          </div>
        )}

        {addOpen && (
          <div className={styles.ctxAvail}>
            {nothingToLink && <p className={styles.refsEmpty}>Tudo do projeto já está vinculado.</p>}
            {availableCharacters.map((c) => (
              <button
                key={`ac-${c.id}`}
                type="button"
                className={styles.ctxAddChip}
                onClick={() =>
                  onSelectionChange({ ...selection, characterIds: [...selection.characterIds, c.id] })
                }
              >
                + {c.name}
              </button>
            ))}
            {availableScenarios.map((s) => (
              <button
                key={`as-${s.id}`}
                type="button"
                className={styles.ctxAddChip}
                onClick={() =>
                  onSelectionChange({ ...selection, scenarioIds: [...selection.scenarioIds, s.id] })
                }
              >
                + {s.name}
              </button>
            ))}
            {availableRefs.map((r) => (
              <button
                key={`ar-${r.id}`}
                type="button"
                className={styles.ctxAddChip}
                onClick={() => onSelectionChange({ ...selection, refIds: [...selection.refIds, r.id] })}
              >
                + {r.label ?? `apoio #${r.id}`}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* parâmetros: todas as opções vêm do catálogo do modelo selecionado */}
      <div className={styles.paramsRow}>
        <div className={styles.param}>
          <label htmlFor="param-model">Modelo</label>
          <select
            id="param-model"
            value={settings.model}
            onChange={(e) => patch({ model: e.target.value })}
          >
            {(isVideo ? catalog.video : catalog.image).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}{m.hint ? ` — ${m.hint}` : ""}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.paramGrid}>
          {isVideo && videoModel && (
            <div className={styles.param}>
              <label htmlFor="param-duration">Duração</label>
              <select
                id="param-duration"
                value={String(settings.duration)}
                onChange={(e) => patch({ duration: Number(e.target.value) })}
              >
                {videoModel.durations.map((d) => (
                  <option key={d} value={d}>{d}s</option>
                ))}
              </select>
            </div>
          )}

          {(isVideo ? videoModel?.resolutions.length : imageModel?.resolutions.length) ? (
            <div className={styles.param}>
              <label htmlFor="param-resolution">Resolução</label>
              <select
                id="param-resolution"
                value={settings.resolution}
                onChange={(e) => patch({ resolution: e.target.value })}
              >
                {(isVideo ? videoModel?.resolutions ?? [] : imageModel?.resolutions ?? []).map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          ) : null}

          <div className={styles.param}>
            <label htmlFor="param-aspect">Proporção</label>
            <select
              id="param-aspect"
              value={settings.aspectRatio}
              onChange={(e) => patch({ aspectRatio: e.target.value })}
            >
              {(isVideo ? videoModel?.aspectRatios ?? [] : imageModel?.aspectRatios ?? []).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          {isVideo && videoModel?.seed && (
            <div className={styles.param}>
              <label htmlFor="param-seed">Seed</label>
              <input
                id="param-seed"
                type="number"
                inputMode="numeric"
                placeholder="aleatória"
                value={settings.seed ?? ""}
                onChange={(e) =>
                  patch({ seed: e.target.value === "" ? null : Number(e.target.value) })
                }
              />
            </div>
          )}

          {videoModel && needsFrameChoice(videoModel, hasFrame, refCount) && (
            <div className={`${styles.param} ${styles.paramWide}`}>
              <label htmlFor="param-frame-mode">Primeiro quadro</label>
              <select
                id="param-frame-mode"
                value={settings.frameMode ?? "exact"}
                onChange={(e) =>
                  patch({ frameMode: e.target.value === "reference" ? "reference" : "exact" })
                }
              >
                <option value="exact">Exato, sem as referências</option>
                <option value="reference">Aproximado, junto com as referências</option>
              </select>
            </div>
          )}
        </div>

        {isVideo && videoModel?.audio === "optional" && (
          <label className={styles.checkRow}>
            <input
              type="checkbox"
              checked={settings.generateAudio}
              onChange={(e) => patch({ generateAudio: e.target.checked })}
            />
            Gerar áudio junto
          </label>
        )}

        {videoModel?.audio === "always" && (
          <div className={styles.checkRow}>Este modelo sempre gera áudio.</div>
        )}

        {notes.map((note) => (
          <p key={note} className={styles.modelNote}>{note}</p>
        ))}

        {estimate !== null && <div className={styles.estimate}>{formatEstimate(estimate)}</div>}
      </div>

      {frameChip && (
        <div className={styles.frameChipRow}>
          <span className={styles.frameChip}>
            primeiro quadro: {frameChip}
            <button type="button" aria-label="Descartar quadro capturado" onClick={onClearFrame}>
              <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
            </button>
          </span>
        </div>
      )}

      {attachments.length > 0 && (
        <div className={styles.attachRow}>
          {attachments.map((a, i) => (
            <span key={i} className={styles.attachThumb} title={a.name ?? "imagem anexada"}>
              <img src={a.dataUrl} alt={a.name ?? `anexo ${i + 1}`} />
              <button
                type="button"
                aria-label={`Remover ${a.name ?? `anexo ${i + 1}`}`}
                onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
              >
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </span>
          ))}
        </div>
      )}

      <div className={styles.composer}>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          className={styles.attachBtn}
          title="Anexar imagens de referência"
          aria-label="Anexar imagens de referência"
          disabled={attachments.length >= MAX_ATTACHMENTS}
          onClick={() => fileRef.current?.click()}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 12.5l-8.5 8.5a6 6 0 0 1-8.5-8.5l8.5-8.5a4 4 0 0 1 5.7 5.7L9.7 18.2a2 2 0 0 1-2.9-2.9l7.8-7.8" /></svg>
        </button>
        <textarea
          ref={textareaRef}
          rows={1}
          placeholder={
            isVideo
              ? "Descreva a cena… ex.: o personagem atravessa a rua enquanto a câmera acompanha"
              : "Descreva a imagem… ex.: o personagem no cenário, plano médio, luz de fim de tarde"
          }
          aria-label="Mensagem para a IA"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <button className={styles.send} title="Enviar" aria-label="Enviar" disabled={sending} onClick={() => send(input)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 12l16-8-6 16-3-7-7-1z" /></svg>
        </button>
      </div>
    </aside>
  );
}

function ContextChip({
  image, title, tag, onRemove,
}: {
  image: string | null;
  title: string;
  tag: string;
  onRemove: () => void;
}) {
  return (
    <div className={styles.ctxChip}>
      {image ? (
        <img src={`/api/files/${image}`} alt="" />
      ) : (
        <span className={styles.ctxChipBlank} aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>
      )}
      <span className={styles.ctxChipText}>
        <b>{title}</b>
        <em>{tag}</em>
      </span>
      <button type="button" aria-label={`Desvincular ${title}`} onClick={onRemove}>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
    </div>
  );
}
