"use client";

import { useEffect, useRef, useState } from "react";
import { fileUrl, seconds } from "./api";
import styles from "./episode.module.css";

export type PlayerClip = {
  sceneId: number;
  number: number;
  title: string;
  path: string;
  poster: string | null;
  start: number;
  end: number | null;
  approved: boolean;
  /** Só para a largura na faixa; o fim real vem do arquivo. */
  length: number;
};

/** Toca as cenas em sequência, com os mesmos cortes que vão para a timeline. */
export function EpisodePlayer({ clips, aspectRatio }: { clips: PlayerClip[]; aspectRatio: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const clip = clips[Math.min(index, clips.length - 1)];
  const next = clips[index + 1];

  function advance() {
    if (index + 1 < clips.length) setIndex(index + 1);
    else {
      setPlaying(false);
      setIndex(0);
    }
  }

  // o corte do fim é checado a cada quadro: `timeupdate` só dispara umas 4 vezes por segundo
  useEffect(() => {
    if (!playing || clip.end === null) return;
    let frame = 0;
    const check = () => {
      const video = videoRef.current;
      if (video && clip.end !== null && video.currentTime >= clip.end) advance();
      else frame = requestAnimationFrame(check);
    };
    frame = requestAnimationFrame(check);
    return () => cancelAnimationFrame(frame);
  });

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    if (playing) video.pause();
    else void video.play().catch(() => setPlaying(false));
    setPlaying(!playing);
  }

  return (
    <div className={styles.player}>
      <div className={styles.playerStage} style={{ aspectRatio: aspectRatio.replace(":", " / ") }}>
        <video
          key={`${clip.sceneId}:${clip.path}`}
          ref={videoRef}
          src={fileUrl(clip.path)}
          poster={clip.poster ? fileUrl(clip.poster) : undefined}
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => {
            e.currentTarget.currentTime = clip.start;
            if (playing) void e.currentTarget.play().catch(() => setPlaying(false));
          }}
          onEnded={advance}
          onClick={toggle}
        />
        {next && <video key={`next:${next.path}`} src={fileUrl(next.path)} preload="auto" muted hidden />}
        {!playing && (
          <button type="button" className={styles.playBtn} onClick={toggle} aria-label="Assistir ao episódio">
            <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
          </button>
        )}
      </div>
      <div className={styles.strip}>
        {clips.map((c, i) => (
          <button
            key={c.sceneId}
            type="button"
            className={`${styles.stripItem} ${i === index ? styles.stripOn : ""} ${c.approved ? styles.stripOk : ""}`}
            style={{ flexGrow: Math.max(c.length, 1) }}
            title={`Cena ${c.number}: ${c.title}${c.approved ? " (aprovada)" : ""}`}
            aria-label={`Ir para a cena ${c.number}: ${c.title}`}
            aria-current={i === index}
            onClick={() => setIndex(i)}
          >
            {c.number}
          </button>
        ))}
      </div>
      <p className={styles.playerCaption}>
        Cena {clip.number}: {clip.title} <span>· {seconds(clip.length)}</span>
      </p>
    </div>
  );
}
