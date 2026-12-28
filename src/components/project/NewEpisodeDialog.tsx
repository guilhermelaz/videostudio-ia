"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import styles from "./project.module.css";

export function NewEpisodeDialog({ projectId, onClose }: { projectId: number; onClose: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [logline, setLogline] = useState("");
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [targetSeconds, setTargetSeconds] = useState("45");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/episodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, logline, aspectRatio, targetSeconds: Number(targetSeconds) }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (res?.ok) return router.push(`/episodio/${data.id}`);
    setError(data?.error ?? "Não consegui criar o episódio. Tente novamente.");
    setBusy(false);
  }

  return (
    <div className={styles.overlay} onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className={styles.dialog} role="dialog" aria-modal="true" aria-label="Novo episódio" onSubmit={onSubmit}>
        <h2>Novo episódio</h2>
        <div className={styles.field}>
          <label htmlFor="ep-titulo">Título</label>
          <input id="ep-titulo" className={styles.input} autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className={styles.field}>
          <label htmlFor="ep-conflito">Conflito <span className={styles.optional}>(opcional)</span></label>
          <textarea id="ep-conflito" className={styles.textarea} placeholder="Quem quer o quê, o que impede e o que se perde" value={logline} onChange={(e) => setLogline(e.target.value)} />
        </div>
        <div className={styles.row}>
          <div className={styles.field}>
            <label htmlFor="ep-formato">Formato</label>
            <select id="ep-formato" className={styles.select} value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value)}>
              <option value="9:16">9:16 vertical</option>
              <option value="16:9">16:9 horizontal</option>
              <option value="1:1">1:1 quadrado</option>
            </select>
          </div>
          <div className={styles.field}>
            <label htmlFor="ep-duracao">Duração alvo (segundos)</label>
            <input id="ep-duracao" className={styles.input} type="number" min={5} max={600} value={targetSeconds} onChange={(e) => setTargetSeconds(e.target.value)} />
          </div>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.actions}>
          <button type="button" className={styles.btnGhost} disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className={styles.btnPrimary} disabled={busy}>{busy ? "Criando…" : "Criar episódio"}</button>
        </div>
      </form>
    </div>
  );
}
