"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { EpisodeDetail, EpisodeEntity, SceneDetail } from "@/lib/episodes";
import { estimateVideoUsd, needsFrameChoice, videoNotes, type Catalog, type FrameMode } from "@/lib/models";
import { FRAMINGS, type Shot } from "@/lib/novela/script";
import type { Defaults } from "@/lib/settings";
import form from "@/components/project/project.module.css";
import { seconds, send, usd } from "./api";
import styles from "./episode.module.css";

type Save = (method: string, url: string, body?: unknown) => Promise<void>;

function Dialog({
  title,
  submit,
  wide,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  submit: string;
  wide?: boolean;
  onClose: () => void;
  onSubmit: () => Promise<void>;
  children: ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function go(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não consegui concluir.");
      setBusy(false);
    }
  }

  return (
    <div className={form.overlay} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className={`${form.dialog} ${wide ? styles.dialogScene : ""}`} role="dialog" aria-modal="true" aria-label={title} onSubmit={go}>
        <h2>{title}</h2>
        {children}
        {error && <p className={form.error} role="alert">{error}</p>}
        <div className={form.actions}>
          <button type="button" className={form.btnGhost} disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className={form.btnPrimary} disabled={busy}>{busy ? "Aguarde…" : submit}</button>
        </div>
      </form>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className={form.field}>
      <span className={form.fieldLabel}>{label}</span>
      {children}
      {hint && <span className={form.hint}>{hint}</span>}
    </label>
  );
}

// ── dados do episódio ────────────────────────────────────────────────────────

export function EpisodeDialog({ detail, save, onClose }: { detail: EpisodeDetail; save: Save; onClose: () => void }) {
  const { episode } = detail;
  const [v, setV] = useState({
    title: episode.title,
    logline: episode.logline ?? "",
    synopsis: episode.synopsis ?? "",
    style: episode.style ?? "",
    cliffhanger: episode.cliffhanger ?? "",
    language: episode.language,
    aspectRatio: episode.aspectRatio,
    targetSeconds: String(episode.targetSeconds),
  });
  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value });

  return (
    <Dialog
      title="Editar episódio"
      submit="Salvar"
      onClose={onClose}
      onSubmit={() => save("PATCH", `/api/episodes/${episode.id}`, { ...v, targetSeconds: Number(v.targetSeconds) })}
    >
      <Field label="Título"><input className={form.input} value={v.title} onChange={set("title")} /></Field>
      <Field label="Conflito" hint="Quem quer o quê, o que impede e o que se perde.">
        <textarea className={form.textarea} value={v.logline} onChange={set("logline")} />
      </Field>
      <Field label="Estilo visual" hint="Vai em todo quadro e todo vídeo. Mudar depois deixa as cenas diferentes entre si.">
        <textarea className={form.textarea} value={v.style} onChange={set("style")} />
      </Field>
      <Field label="Gancho do final"><textarea className={form.textarea} value={v.cliffhanger} onChange={set("cliffhanger")} /></Field>
      <Field label="Sinopse"><textarea className={form.textarea} value={v.synopsis} onChange={set("synopsis")} /></Field>
      <div className={form.rowThree}>
        <Field label="Formato">
          <select className={form.select} value={v.aspectRatio} onChange={set("aspectRatio")}>
            {[...new Set(["9:16", "16:9", "1:1", episode.aspectRatio])].map((r) => <option key={r}>{r}</option>)}
          </select>
        </Field>
        <Field label="Duração alvo (s)">
          <input className={form.input} type="number" min={5} max={600} value={v.targetSeconds} onChange={set("targetSeconds")} />
        </Field>
        <Field label="Idioma das falas"><input className={form.input} value={v.language} onChange={set("language")} /></Field>
      </div>
    </Dialog>
  );
}

// ── cena e planos ────────────────────────────────────────────────────────────

const EMPTY_SHOT: Shot = {
  seconds: 3,
  framing: FRAMINGS[1],
  action: "",
  characterIds: [],
  speakerId: null,
  line: null,
  delivery: null,
  offscreen: false,
};

export function SceneDialog({
  episodeId,
  scene,
  characters,
  scenarios,
  save,
  onClose,
}: {
  episodeId: number;
  /** null cria uma cena no fim. */
  scene: SceneDetail | null;
  characters: EpisodeEntity[];
  scenarios: EpisodeEntity[];
  save: Save;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(scene?.title ?? "");
  const [scenarioId, setScenarioId] = useState(scene?.scenarioId ?? scenarios[0]?.id ?? 0);
  const [mood, setMood] = useState(scene?.mood ?? "");
  const [continuity, setContinuity] = useState(scene?.continuity ?? "");
  const [onScreenText, setOnScreenText] = useState(scene?.onScreenText ?? "");
  const [shots, setShots] = useState<Shot[]>(scene?.shots.length ? scene.shots : [EMPTY_SHOT]);
  const patch = (i: number, change: Partial<Shot>) =>
    setShots((list) => list.map((s, j) => (j === i ? { ...s, ...change } : s)));

  return (
    <Dialog
      title={scene ? `Editar cena ${scene.number}` : "Nova cena"}
      submit="Salvar cena"
      wide
      onClose={onClose}
      onSubmit={() =>
        save(scene ? "PATCH" : "POST", scene ? `/api/scenes/${scene.id}` : `/api/episodes/${episodeId}/scenes`, {
          title,
          scenarioId: scenarioId || null,
          mood,
          continuity,
          onScreenText,
          shots,
        })
      }
    >
      <div className={form.row}>
        <Field label="Título"><input className={form.input} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Cenário">
          <select className={form.select} value={scenarioId} onChange={(e) => setScenarioId(Number(e.target.value))}>
            <option value={0}>Sem cenário</option>
            {scenarios.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
      </div>

      {shots.map((shot, i) => (
        <fieldset key={i} className={styles.shotEdit}>
          <legend>Plano {i + 1}</legend>
          <div className={form.row}>
            <Field label="Segundos">
              <input className={form.input} type="number" min={0.5} max={30} step={0.5} value={shot.seconds} onChange={(e) => patch(i, { seconds: Number(e.target.value) })} />
            </Field>
            <Field label="Enquadramento">
              <select className={form.select} value={shot.framing} onChange={(e) => patch(i, { framing: e.target.value })}>
                {[...new Set<string>([...FRAMINGS, shot.framing])].map((f) => <option key={f}>{f}</option>)}
              </select>
            </Field>
          </div>
          <Field label="O que se vê">
            <textarea className={form.textarea} value={shot.action} onChange={(e) => patch(i, { action: e.target.value })} />
          </Field>
          <div className={form.field}>
            <span className={form.fieldLabel}>Quem aparece</span>
            <div className={form.chips}>
              {characters.map((c) => {
                const on = shot.characterIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`${form.chip} ${on ? form.chipOn : ""}`}
                    aria-pressed={on}
                    onClick={() => patch(i, { characterIds: on ? shot.characterIds.filter((x) => x !== c.id) : [...shot.characterIds, c.id] })}
                  >
                    {c.sheetPath ? <img src={`/api/files/${c.sheetPath}`} alt="" /> : <span className={form.chipDot} />}
                    <span>{c.name}</span>
                  </button>
                );
              })}
              {characters.length === 0 && <span className={form.hint}>O projeto ainda não tem personagens.</span>}
            </div>
          </div>
          <Field label="Fala exata">
            <input className={form.input} value={shot.line ?? ""} onChange={(e) => patch(i, { line: e.target.value || null, speakerId: shot.speakerId ?? shot.characterIds[0] ?? null })} />
          </Field>
          {shot.line && (
            <div className={form.row}>
              <Field label="Quem fala">
                <select className={form.select} value={shot.speakerId ?? 0} onChange={(e) => patch(i, { speakerId: Number(e.target.value) || null })}>
                  <option value={0}>Escolha</option>
                  {characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Jeito de falar">
                <input className={form.input} value={shot.delivery ?? ""} onChange={(e) => patch(i, { delivery: e.target.value || null })} />
              </Field>
            </div>
          )}
          {shot.line && (
            <label className={form.check}>
              <input type="checkbox" checked={shot.offscreen} onChange={(e) => patch(i, { offscreen: e.target.checked })} />
              A voz vem de fora da imagem
            </label>
          )}
          {shots.length > 1 && (
            <button type="button" className={styles.textBtn} onClick={() => setShots((list) => list.filter((_, j) => j !== i))}>
              Remover plano
            </button>
          )}
        </fieldset>
      ))}
      <button type="button" className={form.btnGhost} onClick={() => setShots((list) => [...list, { ...EMPTY_SHOT, characterIds: list.at(-1)?.characterIds ?? [] }])}>
        Adicionar plano
      </button>

      <Field label="Luz e clima"><input className={form.input} value={mood} onChange={(e) => setMood(e.target.value)} /></Field>
      <Field label="Continuidade" hint="Lado de cada pessoa, roupa e quantos objetos há. A IA esquece tudo entre uma cena e outra.">
        <textarea className={form.textarea} value={continuity} onChange={(e) => setContinuity(e.target.value)} />
      </Field>
      <Field label="Texto de tela" hint="Entra na edição do vídeo. Não é pedido à IA.">
        <input className={form.input} value={onScreenText} onChange={(e) => setOnScreenText(e.target.value)} />
      </Field>
    </Dialog>
  );
}

// ── gerar quadro ou vídeo ────────────────────────────────────────────────────

export function GenerateDialog({
  kind,
  scene,
  catalog,
  defaults,
  save,
  onClose,
}: {
  kind: "image" | "video";
  scene: SceneDetail;
  catalog: Catalog;
  defaults: Defaults;
  save: Save;
  onClose: () => void;
}) {
  const models = kind === "image" ? catalog.image : catalog.video;
  const preferred = kind === "image" ? defaults.imageModel : defaults.videoModel;
  const [model, setModel] = useState(models.some((m) => m.id === preferred) ? preferred : models[0]?.id ?? "");
  const info = catalog.video.find((m) => m.id === model);
  const [resolution, setResolution] = useState("");
  const [audio, setAudio] = useState(true);
  const [instruction, setInstruction] = useState("");
  const [frameChoice, setFrameChoice] = useState<FrameMode>(scene.frameMode);

  const chosen = info?.resolutions.includes(resolution) ? resolution : info?.resolutions.includes("720p") ? "720p" : info?.resolutions[0] ?? "";
  const hasFrame = Boolean(scene.image.approved ?? scene.image.current);
  const refs = scene.characterIds.length + (scene.scenarioId ? 1 : 0);
  const choosesFrame = Boolean(info && needsFrameChoice(info, hasFrame, refs));
  const notes = kind === "video" && info
    ? videoNotes(info, { hasFrame, refs, characters: scene.characterIds.length, frameMode: frameChoice })
    : [];
  const cost = info ? estimateVideoUsd(info, chosen, scene.duration) : null;
  const fits = !info || info.durations.includes(scene.duration);

  return (
    <Dialog
      title={`${kind === "image" ? "Quadro" : "Vídeo"} da cena ${scene.number}`}
      submit="Gerar"
      onClose={onClose}
      onSubmit={() =>
        save("POST", `/api/scenes/${scene.id}/generate`, {
          kind,
          model,
          instruction,
          ...(kind === "video" ? { resolution: chosen, audio, ...(choosesFrame ? { frameMode: frameChoice } : {}) } : {}),
        })
      }
    >
      <Field label="Modelo">
        <select className={form.select} value={model} onChange={(e) => setModel(e.target.value)}>
          {models.map((m) => <option key={m.id} value={m.id}>{m.label} · {m.hint}</option>)}
        </select>
      </Field>
      {info && kind === "video" && (
        <>
          <Field label="Resolução">
            <select className={form.select} value={chosen} onChange={(e) => setResolution(e.target.value)}>
              {info.resolutions.map((r) => <option key={r}>{r}</option>)}
            </select>
          </Field>
          {info.audio === "always" && <p className={form.hint}>Este modelo sempre gera áudio.</p>}
          {info.audio === "optional" && (
            <label className={form.check}>
              <input type="checkbox" checked={audio} onChange={(e) => setAudio(e.target.checked)} />
              Com falas e som
            </label>
          )}
        </>
      )}
      <Field
        label={kind === "image" && scene.image.current ? "O que mudar" : "Pedido extra (opcional)"}
        hint={kind === "image" && scene.image.current ? "Parte do quadro atual. Uma mudança por vez." : "O roteiro, o elenco e o cenário já vão no pedido."}
      >
        <textarea className={form.textarea} value={instruction} onChange={(e) => setInstruction(e.target.value)} />
      </Field>
      {choosesFrame && (
        <Field label="Como usar o primeiro quadro" hint={frameChoice === scene.frameMode ? "Sugerido pelo roteiro." : "O roteiro sugere a outra opção."}>
          <select className={form.select} value={frameChoice} onChange={(e) => setFrameChoice(e.target.value === "reference" ? "reference" : "exact")}>
            <option value="exact">Exato, sem as referências</option>
            <option value="reference">Aproximado, junto com as referências</option>
          </select>
        </Field>
      )}
      {notes.map((note) => <p key={note} className={form.hint}>{note}</p>)}
      {cost !== null && (
        <div className={form.estimate}>
          <span className={form.estimateValue}>~{usd(cost)}</span>
          <span className={form.estimateNote}>{seconds(scene.duration)} em {chosen}</span>
        </div>
      )}
      {!fits && (
        <p className={form.warn}>
          A cena tem {seconds(scene.duration)} e este modelo só gera {info?.durations.join(", ")}s. Troque o modelo ou ajuste os planos.
        </p>
      )}
    </Dialog>
  );
}

// ── exportar ─────────────────────────────────────────────────────────────────

type ExportSummary = {
  scenes: number;
  seconds: number;
  width: number;
  height: number;
  fps: number;
  skipped: { number: number; title: string; reason: string }[];
  warnings: string[];
};

const FOLDER_KEY = "videostudio:pasta-exportacao";

export function ExportDialog({ episodeId, onClose }: { episodeId: number; onClose: () => void }) {
  const [folder, setFolder] = useState("");
  const [approvedOnly, setApprovedOnly] = useState(false);
  const [summary, setSummary] = useState<ExportSummary | null>(null);

  useEffect(() => {
    try {
      setFolder(localStorage.getItem(FOLDER_KEY) ?? "");
    } catch {}
  }, []);

  useEffect(() => {
    let alive = true;
    setSummary(null);
    send("GET", `/api/episodes/${episodeId}/export?resumo=1${approvedOnly ? "&aprovados=1" : ""}`)
      .then((data) => alive && setSummary(data as ExportSummary))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [episodeId, approvedOnly]);

  return (
    <Dialog
      title="Exportar timeline e arquivos"
      submit="Baixar ZIP"
      onClose={onClose}
      onSubmit={async () => {
        if (!summary?.scenes) throw new Error("Nenhuma cena tem vídeo para exportar.");
        try {
          localStorage.setItem(FOLDER_KEY, folder.trim());
        } catch {}
        const query = new URLSearchParams();
        if (folder.trim()) query.set("pasta", folder.trim());
        if (approvedOnly) query.set("aprovados", "1");
        const a = document.createElement("a");
        a.href = `/api/episodes/${episodeId}/export?${query}`;
        a.download = "";
        a.click();
      }}
    >
      <p className={form.hint}>
        O ZIP traz timeline.xml para DaVinci Resolve e Premiere, os vídeos, os quadros, as folhas, o roteiro e as legendas.
      </p>
      <Field label="Pasta onde você vai abrir o ZIP (opcional)" hint="Caminho completo. Com ele, o editor encontra os vídeos sozinho. Sem ele, o editor pede para localizar a pasta.">
        <input className={form.input} placeholder="/Users/voce/Movies/novela" value={folder} onChange={(e) => setFolder(e.target.value)} />
      </Field>
      <label className={form.check}>
        <input type="checkbox" checked={approvedOnly} onChange={(e) => setApprovedOnly(e.target.checked)} />
        Só as cenas aprovadas
      </label>
      {summary ? (
        <div className={styles.exportInfo}>
          <strong>
            {summary.scenes} {summary.scenes === 1 ? "cena" : "cenas"} · {seconds(summary.seconds)}
            {summary.scenes > 0 && ` · ${summary.width}x${summary.height}`}
          </strong>
          {summary.skipped.map((s) => <span key={s.number}>Cena {s.number} fica de fora: {s.reason}.</span>)}
          {summary.warnings.map((w) => <span key={w}>{w}</span>)}
        </div>
      ) : (
        <p className={form.hint}>Conferindo as cenas…</p>
      )}
    </Dialog>
  );
}
