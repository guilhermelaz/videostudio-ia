"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import type { ReviewNote } from "@/lib/db/schema";
import type { EpisodeEntity, MediaState, SceneDetail } from "@/lib/episodes";
import type { LintIssue } from "@/lib/novela/script";
import form from "@/components/project/project.module.css";
import { fileUrl, seconds, usd } from "./api";
import { Notes } from "./Notes";
import styles from "./episode.module.css";

type Props = {
  scene: SceneDetail;
  first: boolean;
  last: boolean;
  characters: EpisodeEntity[];
  scenarioName: string | null;
  notes: ReviewNote[];
  issues: LintIssue[];
  busy: boolean;
  act: (method: string, url: string, body?: unknown) => Promise<boolean>;
  onEdit: () => void;
  onMove: (step: -1 | 1) => void;
  onGenerate: (kind: "image" | "video") => void;
};

export function SceneCard({ scene, first, last, characters, scenarioName, notes, issues, busy, act, onEdit, onMove, onGenerate }: Props) {
  const [confirming, setConfirming] = useState(false);
  const url = `/api/scenes/${scene.id}`;
  const nameOf = (id: number | null) => characters.find((c) => c.id === id)?.name ?? "?";
  let clock = 0;

  return (
    <article className={styles.scene} id={`cena-${scene.id}`}>
      <header className={styles.sceneHead}>
        <span className={styles.sceneNumber}>{scene.number}</span>
        <div className={styles.sceneTitle}>
          <h3>{scene.title}</h3>
          <p>{[seconds(scene.duration), scenarioName ?? "sem cenário", scene.mood].filter(Boolean).join(" · ")}</p>
        </div>
        <div className={styles.sceneTools}>
          <button type="button" className={styles.iconBtn} aria-label="Mover cena para cima" disabled={first || busy} onClick={() => onMove(-1)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
          </button>
          <button type="button" className={styles.iconBtn} aria-label="Mover cena para baixo" disabled={last || busy} onClick={() => onMove(1)}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
          </button>
          <button type="button" className={styles.textBtn} onClick={onEdit}>Editar</button>
          <button
            type="button"
            className={`${styles.textBtn} ${styles.dangerText}`}
            disabled={busy}
            onClick={() => (confirming ? void act("DELETE", url) : setConfirming(true))}
            onBlur={() => setConfirming(false)}
          >
            {confirming ? "Confirmar?" : "Excluir"}
          </button>
        </div>
      </header>

      <div className={styles.sceneBody}>
        <ol className={styles.shots}>
          {scene.shots.map((shot, i) => {
            const from = clock;
            clock += shot.seconds;
            return (
              <li key={i}>
                <span className={styles.shotTime}>{seconds(from)}</span>
                <div>
                  <p className={styles.shotAction}>{shot.action || "Sem ação descrita"}</p>
                  <p className={styles.shotMeta}>
                    {[shot.framing, shot.characterIds.map(nameOf).join(", ")].filter(Boolean).join(" · ")}
                  </p>
                  {shot.line && (
                    <p className={styles.shotLine}>
                      <strong>{nameOf(shot.speakerId)}{shot.offscreen ? " (fora da imagem)" : ""}:</strong> {shot.line}
                      {shot.delivery && <em> {shot.delivery}</em>}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
          {scene.shots.length === 0 && <li className={form.hint}>Sem planos ainda.</li>}
        </ol>

        <div className={styles.media}>
          <Media kind="image" scene={scene} media={scene.image} busy={busy} act={act} onGenerate={() => onGenerate("image")} />
          <Media kind="video" scene={scene} media={scene.video} busy={busy} act={act} onGenerate={() => onGenerate("video")} />
        </div>
      </div>

      {(scene.continuity || scene.onScreenText) && (
        <dl className={styles.extra}>
          {scene.continuity && <div><dt>Continuidade</dt><dd>{scene.continuity}</dd></div>}
          {scene.onScreenText && <div><dt>Texto de tela</dt><dd>{scene.onScreenText}</dd></div>}
        </dl>
      )}

      {issues.length > 0 && (
        <ul className={styles.issues}>
          {issues.map((i, n) => (
            <li key={n} className={i.level === "erro" ? styles.issueError : ""}>
              {i.shot ? `Plano ${i.shot}: ` : ""}{i.message}
            </li>
          ))}
        </ul>
      )}

      <Notes targetType="scene" targetId={scene.id} versionId={(scene.video.current ?? scene.image.current)?.id ?? null} notes={notes} act={act} />
    </article>
  );
}

function Media({
  kind,
  scene,
  media,
  busy,
  act,
  onGenerate,
}: {
  kind: "image" | "video";
  scene: SceneDetail;
  media: MediaState;
  busy: boolean;
  act: Props["act"];
  onGenerate: () => void;
}) {
  const label = kind === "image" ? "Quadro" : "Vídeo";
  const key = kind === "image" ? "approvedImageVersionId" : "approvedVideoVersionId";
  const { current, approved } = media;
  // depois de aprovada uma versão, uma nova pode chegar: mostramos a nova e avisamos
  const isApproved = Boolean(current && approved?.id === current.id);
  const url = `/api/scenes/${scene.id}`;

  return (
    <section className={styles.mediaCol} aria-label={`${label} da cena ${scene.number}`}>
      <div className={styles.mediaHead}>
        <span>{label}</span>
        <span className={isApproved ? styles.tagOk : styles.tag}>
          {media.pending ? "gerando…" : isApproved ? "aprovado" : current ? (approved ? `v${approved.number} aprovada` : "a aprovar") : "não gerado"}
        </span>
      </div>
      <div className={styles.mediaBox}>
        {current?.filePath ? (
          kind === "image" ? (
            <a href={fileUrl(current.filePath)} target="_blank" rel="noreferrer" aria-label="Abrir quadro em tamanho real">
              <img src={fileUrl(current.filePath)} alt={`Quadro da cena ${scene.number}`} loading="lazy" />
            </a>
          ) : (
            <video key={current.id} src={fileUrl(current.filePath)} poster={current.posterPath ? fileUrl(current.posterPath) : undefined} controls playsInline preload="metadata" />
          )
        ) : (
          <span className={styles.mediaEmpty}>{media.pending ? "" : `Sem ${label.toLowerCase()}`}</span>
        )}
        {media.pending && (
          <div className={styles.mediaBusy}><span className={form.spinner} />gerando…</div>
        )}
      </div>
      {media.error && <p className={styles.mediaError}>{media.error}</p>}
      <div className={styles.mediaActions}>
        {current && (
          <button
            type="button"
            className={isApproved ? styles.smallBtn : styles.approveBtn}
            disabled={busy || media.pending}
            onClick={() => act("PATCH", url, { [key]: isApproved ? null : current.id })}
          >
            {isApproved ? "Desfazer aprovação" : `Aprovar v${current.number}`}
          </button>
        )}
        <button type="button" className={styles.smallBtn} disabled={busy || media.pending} onClick={onGenerate}>
          {current ? "Refazer" : `Gerar ${label.toLowerCase()}`}
        </button>
        {media.creationId && <Link className={styles.textBtn} href={`/criacao/${media.creationId}`}>Abrir no editor</Link>}
      </div>
      {media.costUsd > 0 && (
        <p className={styles.mediaCost}>{media.versionCount} {media.versionCount === 1 ? "versão" : "versões"} · {usd(media.costUsd)}</p>
      )}
      {kind === "video" && current && <Trim scene={scene} busy={busy} act={act} />}
    </section>
  );
}

function Trim({ scene, busy, act }: { scene: SceneDetail; busy: boolean; act: Props["act"] }) {
  const [start, setStart] = useState(String(scene.trimStart));
  const [end, setEnd] = useState(scene.trimEnd === null ? "" : String(scene.trimEnd));

  useEffect(() => {
    setStart(String(scene.trimStart));
    setEnd(scene.trimEnd === null ? "" : String(scene.trimEnd));
  }, [scene.trimStart, scene.trimEnd]);

  const number = (raw: string) => Number(raw.replace(",", "."));
  const dirty = number(start || "0") !== scene.trimStart || (end.trim() ? number(end) : null) !== scene.trimEnd;

  function submit(e: FormEvent) {
    e.preventDefault();
    void act("PATCH", `/api/scenes/${scene.id}`, { trimStart: number(start || "0"), trimEnd: end.trim() ? number(end) : null });
  }

  return (
    <form className={styles.trim} onSubmit={submit}>
      <span>Corte</span>
      <input inputMode="decimal" aria-label="Início do corte, em segundos" value={start} onChange={(e) => setStart(e.target.value)} />
      <span>a</span>
      <input inputMode="decimal" aria-label="Fim do corte, em segundos" placeholder="fim" value={end} onChange={(e) => setEnd(e.target.value)} />
      <span>s</span>
      {dirty && <button type="submit" className={styles.smallBtn} disabled={busy}>Salvar</button>}
    </form>
  );
}
