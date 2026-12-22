"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import styles from "./projects.module.css";

export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Informe um nome para o projeto.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.id) {
        setError(data?.error ?? "Não consegui criar o projeto.");
        setBusy(false);
        return;
      }
      router.push(`/projeto/${data.id}`);
    } catch {
      setError("Falha de conexão com o servidor.");
      setBusy(false);
    }
  }

  return (
    <div
      className={styles.overlay}
      role="dialog"
      aria-modal="true"
      aria-labelledby="novo-projeto-titulo"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className={styles.dialog} onSubmit={submit}>
        <h2 id="novo-projeto-titulo">Novo projeto</h2>

        <label className={styles.field}>
          <span>Nome do projeto</span>
          <input
            ref={inputRef}
            className={styles.input}
            value={name}
            placeholder="ex.: Luta de chá revelação"
            onChange={(e) => setName(e.target.value)}
          />
        </label>

        <p className={styles.fieldHint}>
          Personagens e cenários ficam dentro do projeto — você cria eles na próxima tela.
        </p>

        {error && <p className={styles.dialogError}>{error}</p>}

        <div className={styles.dialogActions}>
          <button type="button" className={styles.btnGhost} onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className={styles.btnPrimary} disabled={busy}>
            {busy ? "Criando…" : "Criar projeto"}
          </button>
        </div>
      </form>
    </div>
  );
}
