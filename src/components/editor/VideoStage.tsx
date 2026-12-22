"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type { Version } from "@/lib/db/schema";
import { modelLabel } from "@/lib/models";
import styles from "./editor.module.css";

export type VideoStageHandle = {
  /** PNG data URL do quadro exibido agora, ou null se o vídeo ainda não tem imagem. */
  captureFrame: () => string | null;
};

type Props = {
  version: Version | null;
  versions: Version[];
  onApplyVersion: (v: Version) => void;
  /** Manda o quadro capturado para a próxima geração; `continuation` = seguir a cena. */
  onUseFrame: (png: string, continuation: boolean) => void;
  onRetry: () => void;
};

function two(n: number): string {
  return String(Math.floor(n)).padStart(2, "0");
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  return `${two(total / 60)}:${two(total % 60)}`;
}

/** Custo real vem com 4 casas: US$ 0,0842. */
function formatUsd(usd: number): string {
  return `US$ ${usd.toFixed(4).replace(".", ",")}`;
}

function formatSeconds(s: number): string {
  return `${s.toFixed(1).replace(".", ",")} s`;
}

export const VideoStage = forwardRef<VideoStageHandle, Props>(function VideoStage(
  { version, versions, onApplyVersion, onUseFrame, onRetry },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const versionsPopRef = useRef<HTMLDivElement>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [clipSeconds, setClipSeconds] = useState<number | null>(null);
  const [ratio, setRatio] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const generating = version?.status === "pending" || version?.status === "running";
  const failed = version?.status === "failed";
  const ready = Boolean(version && version.status === "completed" && version.filePath);
  const createdAt = version?.createdAt ?? 0;

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!versionsPopRef.current) return;
      if (!versionsPopRef.current.contains(e.target as Node)) setVersionsOpen(false);
    }
    if (versionsOpen) document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [versionsOpen]);

  // vídeo demora minutos: o contador é o sinal de que o job continua vivo
  useEffect(() => {
    if (!generating || !createdAt) {
      setElapsed(null);
      return;
    }
    const tick = () => setElapsed(Math.max(0, Date.now() - createdAt));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [generating, createdAt]);

  useEffect(() => {
    setClipSeconds(null);
    setRatio(null);
  }, [version?.id]);

  function captureFrame(): string | null {
    const el = videoRef.current;
    if (!el || !el.videoWidth || !el.videoHeight) return null;
    const canvas = document.createElement("canvas");
    canvas.width = el.videoWidth;
    canvas.height = el.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // arquivos vêm da própria origem, então o canvas não fica "tainted"
    ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  useImperativeHandle(ref, () => ({ captureFrame }));

  function useCurrentFrame() {
    const png = captureFrame();
    if (png) onUseFrame(png, false);
  }

  async function useLastFrame() {
    const el = videoRef.current;
    if (!el || busy) return;
    setBusy(true);
    try {
      const end = Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.05) : 0;
      if (end > 0 && Math.abs(el.currentTime - end) > 0.02) {
        el.pause();
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            el.removeEventListener("seeked", finish);
            resolve();
          };
          el.addEventListener("seeked", finish);
          el.currentTime = end;
          // se o seek não disparar (codec/rede), não trava a interface
          setTimeout(finish, 2000);
        });
      }
      const png = captureFrame();
      if (png) onUseFrame(png, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.canvasArea}>
      <div className={styles.stageWrap} style={ratio ? { aspectRatio: ratio } : undefined}>
        <div className={styles.thumb}>
          {ready && version?.filePath && (
            <video
              key={version.id}
              ref={videoRef}
              className={styles.videoEl}
              src={`/api/files/${version.filePath}`}
              poster={version.posterPath ? `/api/files/${version.posterPath}` : undefined}
              controls
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                if (Number.isFinite(el.duration)) setClipSeconds(el.duration);
                if (el.videoWidth && el.videoHeight) setRatio(`${el.videoWidth} / ${el.videoHeight}`);
              }}
            />
          )}

          {generating && (
            <div className={styles.genBox}>
              <div className={styles.genSpinner} aria-hidden="true" />
              <h4>Gerando o clipe…</h4>
              <p className={styles.genModel}>{modelLabel(version?.model)}</p>
              <p className={styles.genTimer}>{elapsed === null ? "00:00" : formatElapsed(elapsed)}</p>
              <p className={styles.genHint}>
                Vídeo leva alguns minutos. Pode continuar usando o chat — avisamos aqui quando ficar pronto.
              </p>
            </div>
          )}

          {failed && (
            <div className={styles.failBox}>
              <h4>A geração falhou</h4>
              <p>{version?.error ?? "Erro desconhecido no provedor."}</p>
              <button type="button" className={styles.retryBtn} onClick={onRetry}>
                Tentar de novo
              </button>
            </div>
          )}

          {!version && <div className={styles.genBox}><p className={styles.genHint}>Descreva a cena no chat para gerar o primeiro clipe.</p></div>}
        </div>

        {version && (
          <span className={styles.labelTag}>
            IA · v{version.number}
            {clipSeconds !== null ? ` · ${formatSeconds(clipSeconds)}` : ""}
            {version.costUsd != null ? ` · ${formatUsd(version.costUsd)}` : ""}
          </span>
        )}
      </div>

      {versionsOpen && (
        <div className={styles.versionsPop} ref={versionsPopRef}>
          <div className={styles.vpHead}>
            <h4>Versões anteriores</h4>
            <button className={styles.vpClose} aria-label="Fechar" onClick={() => setVersionsOpen(false)}>✕</button>
          </div>
          {versions.map((v) => (
            <button
              key={v.id}
              className={`${styles.vpItem} ${v.id === version?.id ? styles.vpItemActive : ""}`}
              onClick={() => { onApplyVersion(v); setVersionsOpen(false); }}
              type="button"
            >
              {v.posterPath ? (
                <img className={styles.mini} src={`/api/files/${v.posterPath}`} alt="" />
              ) : (
                <span className={`${styles.mini} ${styles.miniBlank}`} aria-hidden="true" />
              )}
              <span className={styles.metaV}><b>v{v.number}</b> · {v.label ?? "gerada"}</span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.tools}>
        <button
          type="button"
          className={styles.ghostBtn}
          disabled={!ready || busy}
          onClick={useCurrentFrame}
          title="Usa o quadro exibido agora como primeiro quadro da próxima geração"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M8 5v14M16 5v14" /></svg>
          Usar quadro atual
        </button>
        <button
          type="button"
          className={styles.ghostBtn}
          disabled={!ready || busy}
          onClick={useLastFrame}
          title="Continua a cena a partir do último quadro deste clipe"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 6l8 6-8 6V6zM19 5v14" /></svg>
          Continuar cena
        </button>
        <div className={styles.divider} />
        <button
          className={styles.versionsBtn}
          title="Versões anteriores"
          type="button"
          onClick={(e) => { e.stopPropagation(); setVersionsOpen((o) => !o); }}
        >
          <span className={styles.vDot} />Versões
        </button>
      </div>
    </section>
  );
});
