import Link from "next/link";
import type { EpisodeSummary } from "@/lib/episodes";
import styles from "./project.module.css";

export function EpisodeCard({ episode }: { episode: EpisodeSummary }) {
  const state = episode.pending
    ? "gerando…"
    : episode.sceneCount === 0
      ? "sem roteiro"
      : episode.scriptApproved
        ? `${episode.videosReady} de ${episode.sceneCount} vídeos`
        : "roteiro a aprovar";

  return (
    <article className={styles.card}>
      <Link className={styles.cardOpen} href={`/episodio/${episode.id}`}>
        <div className={`${styles.thumb} ${styles.thumbWide}`}>
          {episode.coverPath ? (
            <img src={`/api/files/${episode.coverPath}`} alt="" />
          ) : (
            <div className={styles.placeholder}>sem prévia</div>
          )}
        </div>
        <div>
          <h3 className={styles.cardName}>Ep. {episode.number}: {episode.title}</h3>
          <div className={`${styles.cardSub} ${styles.cardFoot}`}>
            {episode.sceneCount > 0 && <span>{episode.sceneCount} {episode.sceneCount === 1 ? "cena" : "cenas"} · {episode.seconds}s</span>}
            <span className={episode.pending ? styles.running : ""}>{state}</span>
          </div>
        </div>
      </Link>
    </article>
  );
}
