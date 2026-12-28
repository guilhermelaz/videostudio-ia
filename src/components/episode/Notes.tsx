"use client";

import { useState, type FormEvent } from "react";
import type { ReviewNote } from "@/lib/db/schema";
import form from "@/components/project/project.module.css";
import { seconds } from "./api";
import styles from "./episode.module.css";

const SEVERITY = { blocker: "grave", medium: "média", small: "pequena" } as const;

/** Pedidos de ajuste: a pessoa escreve aqui, o agente lê, corrige e responde. */
export function Notes({
  targetType,
  targetId,
  versionId = null,
  notes,
  act,
}: {
  targetType: ReviewNote["targetType"];
  targetId: number;
  versionId?: number | null;
  notes: ReviewNote[];
  act: (method: string, url: string, body?: unknown) => Promise<boolean>;
}) {
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const live = notes.filter((n) => n.status !== "closed");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    if (await act("POST", "/api/notes", { targetType, targetId, versionId, content: text })) {
      setText("");
      setWriting(false);
    }
    setSending(false);
  }

  return (
    <div className={styles.notes}>
      {live.map((n) => (
        <div key={n.id} className={`${styles.note} ${n.status === "fixed" ? styles.noteFixed : ""}`}>
          <div>
            <p className={styles.noteMeta}>
              {n.author === "agent" ? "Agente" : "Você"} · {SEVERITY[n.severity]}
              {n.timecode !== null && ` · em ${seconds(n.timecode)}`}
            </p>
            <p>{n.content}</p>
            {n.status === "fixed" && <p className={styles.noteAnswer}>Corrigido: {n.resolution || "confira a versão nova."}</p>}
          </div>
          <div className={styles.noteActions}>
            {n.status === "fixed" && (
              <button type="button" className={styles.textBtn} onClick={() => act("PATCH", `/api/notes/${n.id}`, { status: "open" })}>Reabrir</button>
            )}
            <button type="button" className={styles.textBtn} onClick={() => act("PATCH", `/api/notes/${n.id}`, { status: "closed" })}>
              {n.status === "fixed" ? "Está certo" : "Descartar"}
            </button>
          </div>
        </div>
      ))}
      {writing ? (
        <form className={styles.noteForm} onSubmit={submit}>
          <textarea
            className={form.textarea}
            autoFocus
            aria-label="O que precisa mudar"
            placeholder="O que está errado e como deveria ficar"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <div className={styles.noteActions}>
            <button type="button" className={styles.textBtn} onClick={() => setWriting(false)}>Cancelar</button>
            <button type="submit" className={styles.smallBtn} disabled={!text.trim() || sending}>Enviar ajuste</button>
          </div>
        </form>
      ) : (
        <button type="button" className={styles.textBtn} onClick={() => setWriting(true)}>Pedir ajuste</button>
      )}
    </div>
  );
}
