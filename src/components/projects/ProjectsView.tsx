"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { relTime } from "@/lib/time";
import { Sidebar } from "@/components/shell/Sidebar";
import shell from "@/components/shell/shell.module.css";
import styles from "./projects.module.css";
import { NewProjectDialog } from "./NewProjectDialog";

export type ProjectListItem = {
  id: number;
  name: string;
  updatedAt: number;
  coverPath: string | null;
  videoCount: number;
  imageCount: number;
  characterCount: number;
  costUsd: number;
};

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function ProjectsView({ initialProjects }: { initialProjects: ProjectListItem[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [projects, setProjects] = useState(initialProjects);
  const [query, setQuery] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (searchParams.get("novo") === "1") setDialogOpen(true);
  }, [searchParams]);

  useEffect(() => {
    // O App Router monta o React no próprio document, então stopPropagation nos
    // handlers do menu não impede este listener de rodar — filtramos pelo alvo.
    function onDocClick(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-project-menu]")) return;
      setMenuFor(null);
      setConfirmDelete(null);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  const visible = projects.filter(
    (p) => !query || p.name.toLowerCase().includes(query.toLowerCase()),
  );

  async function remove(id: number) {
    setBusy(id);
    const res = await fetch(`/api/projects/${id}`, { method: "DELETE" });
    if (res.ok) setProjects((list) => list.filter((p) => p.id !== id));
    setBusy(null);
    setMenuFor(null);
    setConfirmDelete(null);
  }

  async function duplicate(id: number) {
    setBusy(id);
    const res = await fetch(`/api/projects/${id}/duplicate`, { method: "POST" });
    if (res.ok) {
      const list: ProjectListItem[] = await fetch("/api/projects").then((r) => r.json());
      setProjects(list);
    }
    setBusy(null);
    setMenuFor(null);
  }

  function closeDialog() {
    setDialogOpen(false);
    if (searchParams.get("novo")) router.replace("/projetos");
  }

  return (
    <div className={shell.app}>
      <Sidebar projectCount={projects.length} />

      <div className={shell.main}>
        <header className={shell.topbar}>
          <h1>Meus projetos</h1>
          <div className={styles.search}>
            <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" strokeLinecap="round" /></svg>
            <input
              type="search" placeholder="Buscar projeto…"
              aria-label="Buscar projetos"
              value={query} onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </header>

        <div className={styles.content}>
          <div className={styles.grid}>
            <button
              type="button"
              className={`${styles.proj} ${styles.projNew}`}
              onClick={() => setDialogOpen(true)}
            >
              <span className={styles.plus}>
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
              </span>
              <h3>Novo projeto</h3>
              <p>Personagens, cenários e vídeos num lugar só</p>
            </button>

            {visible.map((p) => (
              <article key={p.id} className={styles.proj} onClick={() => router.push(`/projeto/${p.id}`)}>
                <div className={styles.prev}>
                  {p.coverPath ? (
                    <img src={`/api/files/${p.coverPath}`} alt={p.name} />
                  ) : (
                    <div className={styles.prevEmpty} aria-hidden="true">
                      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M10 9.5l5 2.5-5 2.5z" /></svg>
                    </div>
                  )}
                  <span className={styles.badge}>
                    {plural(p.videoCount, "vídeo", "vídeos")}
                  </span>
                </div>
                <div className={styles.metaRow}>
                  <div>
                    <h3>{p.name}</h3>
                    <div className={styles.sub}>
                      editado {relTime(p.updatedAt)} · {plural(p.characterCount, "personagem", "personagens")}
                      {p.imageCount > 0 && ` · ${plural(p.imageCount, "imagem", "imagens")}`}
                      {p.costUsd > 0 && ` · US$ ${p.costUsd.toFixed(2)}`}
                    </div>
                  </div>
                  <div data-project-menu onClick={(e) => e.stopPropagation()}>
                    <button
                      className={styles.menu} aria-label="Mais opções" type="button"
                      aria-expanded={menuFor === p.id}
                      onClick={() => {
                        setConfirmDelete(null);
                        setMenuFor(menuFor === p.id ? null : p.id);
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
                    </button>
                    {menuFor === p.id && (
                      <div className={styles.menuPop}>
                        <a href={`/api/projects/${p.id}/export`} download>
                          Exportar clipes (.zip)
                        </a>
                        <button type="button" disabled={busy === p.id} onClick={() => duplicate(p.id)}>
                          {busy === p.id ? "Duplicando…" : "Duplicar projeto"}
                        </button>
                        {confirmDelete === p.id ? (
                          <button
                            type="button" className={styles.danger} disabled={busy === p.id}
                            onClick={() => remove(p.id)}
                          >
                            {busy === p.id ? "Excluindo…" : "Confirmar exclusão?"}
                          </button>
                        ) : (
                          <button type="button" className={styles.danger} onClick={() => setConfirmDelete(p.id)}>
                            Excluir projeto
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
          {visible.length === 0 && projects.length > 0 && (
            <p className={styles.empty}>Nenhum projeto encontrado para “{query}”.</p>
          )}
        </div>
      </div>

      {dialogOpen && <NewProjectDialog onClose={closeDialog} />}
    </div>
  );
}
