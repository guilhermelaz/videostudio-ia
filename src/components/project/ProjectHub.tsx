"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Project, ProjectRef, Version } from "@/lib/db/schema";
import type { EpisodeSummary } from "@/lib/episodes";
import type { Catalog } from "@/lib/models";
import type { Defaults } from "@/lib/settings";
import { Sidebar } from "@/components/shell/Sidebar";
import shell from "@/components/shell/shell.module.css";
import styles from "./project.module.css";
import { CharacterDialog } from "./CharacterDialog";
import { EpisodeCard } from "./EpisodeCard";
import { NewCreationDialog } from "./NewCreationDialog";
import { NewEpisodeDialog } from "./NewEpisodeDialog";
import { useSheetQueue } from "./useSheetQueue";

export type EntityRef = { id: number; path: string; label: string | null };

export type EntityItem = {
  id: number;
  name: string;
  prompt: string | null;
  sheetPath: string | null;
  /** Só personagens têm voz e prancha de ângulos. */
  voice?: string | null;
  turnaroundPath?: string | null;
  approvedAt: number | null;
  /** Narração: só fala fora de quadro, então não tem folha. */
  voiceOnly?: boolean;
  refs: EntityRef[];
};

export type CreationItem = {
  id: number;
  kind: "image" | "video";
  name: string;
  currentVersion: Version | null;
  versionCount: number;
  costUsd: number | null;
};

type Props = {
  project: Project;
  projectCount: number;
  catalog: Catalog;
  defaults: Defaults;
  characters: EntityItem[];
  scenarios: EntityItem[];
  refs: ProjectRef[];
  creations: CreationItem[];
  episodes: EpisodeSummary[];
};

type Tab = "episodes" | "characters" | "scenarios" | "images" | "videos";
type EntityKind = "character" | "scenario";

const TABS: { id: Tab; label: string }[] = [
  { id: "episodes", label: "Episódios" },
  { id: "characters", label: "Personagens" },
  { id: "scenarios", label: "Cenários" },
  { id: "images", label: "Imagens" },
  { id: "videos", label: "Vídeos" },
];

const money = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatUsd(value: number): string {
  return `US$ ${money.format(value)}`;
}

function plural(kind: EntityKind) {
  return kind === "character" ? "characters" : "scenarios";
}

export function ProjectHub({
  project,
  projectCount,
  catalog,
  defaults,
  characters,
  scenarios,
  refs,
  creations,
  episodes,
}: Props) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [saveState, setSaveState] = useState("salvo");
  const [tab, setTab] = useState<Tab>(episodes.length ? "episodes" : "characters");
  const [newEpisode, setNewEpisode] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [confirmFor, setConfirmFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [entityDialog, setEntityDialog] = useState<{ kind: EntityKind; entity: EntityItem | null } | null>(null);
  const [creationDialog, setCreationDialog] = useState<"image" | "video" | null>(null);
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const images = creations.filter((c) => c.kind === "image");
  const videos = creations.filter((c) => c.kind === "video");

  useEffect(() => {
    // mesmo padrão da lista de projetos: o clique cai no document, filtramos pelo alvo
    function onDocClick(e: MouseEvent) {
      if ((e.target as HTMLElement | null)?.closest("[data-hub-menu]")) return;
      setMenuFor(null);
      setConfirmFor(null);
    }
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  const pollIds = creations
    .filter((c) => c.currentVersion?.status === "pending" || c.currentVersion?.status === "running")
    .map((c) => c.id)
    .join(",");

  useEffect(() => {
    if (!pollIds) return;
    // é o /status que faz o servidor avançar os jobs de vídeo; sem ele o card fica preso em "gerando…"
    const timer = setInterval(async () => {
      await Promise.all(
        pollIds.split(",").map((id) => fetch(`/api/creations/${id}/status`).catch(() => null)),
      );
      router.refresh();
    }, 10_000);
    return () => clearInterval(timer);
  }, [pollIds, router]);

  function onNameChange(value: string) {
    setName(value);
    setSaveState("salvando…");
    if (nameTimer.current) clearTimeout(nameTimer.current);
    nameTimer.current = setTimeout(async () => {
      const res = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: value }),
      }).catch(() => null);
      setSaveState(res?.ok ? "salvo · agora" : "erro ao salvar");
    }, 800);
  }

  async function removeEntity(kind: EntityKind, id: number) {
    setBusy(`${kind}:${id}`);
    await fetch(`/api/projects/${project.id}/${plural(kind)}/${id}`, { method: "DELETE" }).catch(() => {});
    setBusy(null);
    setMenuFor(null);
    setConfirmFor(null);
    router.refresh();
  }

  const sheets = useSheetQueue(project.id, () => router.refresh(), setNotice);

  function regenerateSheet(kind: EntityKind, id: number, angulos = false) {
    setMenuFor(null);
    sheets.enqueue([{ kind, id, angulos }]);
  }

  async function patchEntity(kind: EntityKind, id: number, body: unknown) {
    const res = await fetch(`/api/projects/${project.id}/${plural(kind)}/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null);
      setNotice(data?.error ?? "Não consegui salvar. Tente novamente.");
    }
    setMenuFor(null);
    router.refresh();
  }

  async function removeCreation(id: number) {
    setBusy(`creation:${id}`);
    await fetch(`/api/creations/${id}`, { method: "DELETE" }).catch(() => {});
    setBusy(null);
    setMenuFor(null);
    setConfirmFor(null);
    router.refresh();
  }

  const entityTab = tab === "characters" || tab === "scenarios";
  const entityKind: EntityKind = tab === "scenarios" ? "scenario" : "character";
  const entityItems = tab === "scenarios" ? scenarios : characters;
  const missingSheets = entityItems
    .filter((e) => !e.sheetPath && !e.voiceOnly && !sheets.status[`${entityKind}:${e.id}`])
    .map((e) => ({ kind: entityKind, id: e.id }));
  const creationKind: "image" | "video" = tab === "videos" ? "video" : "image";
  const creationItems = tab === "videos" ? videos : images;

  const counts: Record<Tab, number> = {
    episodes: episodes.length,
    characters: characters.length,
    scenarios: scenarios.length,
    images: images.length,
    videos: videos.length,
  };

  return (
    <div className={shell.app}>
      <Sidebar projectCount={projectCount} />

      <div className={shell.main}>
        <header className={shell.topbar}>
          <div className={styles.title}>
            <input value={name} aria-label="Nome do projeto" onChange={(e) => onNameChange(e.target.value)} />
            <span className={styles.saveState}>{saveState}</span>
          </div>
          <div className={shell.topbarActions}>
            <a className={styles.export} href={`/api/projects/${project.id}/export`} download>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
              <span className={styles.exportLabel}>Exportar projeto</span>
            </a>
          </div>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Seções do projeto">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls="painel-projeto"
              className={`${styles.tab} ${tab === t.id ? styles.tabActive : ""}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              <span className={styles.tabCount}>{counts[t.id]}</span>
            </button>
          ))}
        </div>

        <div className={styles.content} id="painel-projeto" role="tabpanel" aria-labelledby={`tab-${tab}`}>
          {notice && (
            <div className={styles.notice}>
              <span>{notice}</span>
              <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)}>
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
          )}

          {entityTab && missingSheets.length > 1 && (
            <div className={styles.bulk}>
              <button type="button" className={styles.export} title="Cada folha é cobrada na sua conta da OpenRouter" onClick={() => sheets.enqueue(missingSheets)}>
                Gerar as {missingSheets.length} folhas que faltam
              </button>
            </div>
          )}

          {tab === "episodes" ? (
            <div className={styles.grid}>
              <button type="button" className={styles.newTile} onClick={() => setNewEpisode(true)}>
                <span className={styles.plus}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <h3>Novo episódio</h3>
                <p>Roteiro em cenas, com o elenco do projeto</p>
              </button>
              {episodes.map((e) => <EpisodeCard key={e.id} episode={e} />)}
            </div>
          ) : entityTab ? (
            <div className={styles.grid}>
              <button
                type="button"
                className={styles.newTile}
                onClick={() => setEntityDialog({ kind: entityKind, entity: null })}
              >
                <span className={styles.plus}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <h3>{entityKind === "character" ? "Novo personagem" : "Novo cenário"}</h3>
                <p>
                  {entityKind === "character"
                    ? "Suba fotos e gere a folha de identidade"
                    : "Suba referências e gere a arte-chave do lugar"}
                </p>
              </button>

              {entityItems.map((item) => (
                <EntityCard
                  key={item.id}
                  item={item}
                  kind={entityKind}
                  busy={sheets.status[`${entityKind}:${item.id}`] ?? (busy === `${entityKind}:${item.id}` ? "excluindo…" : null)}
                  menuOpen={menuFor === `${entityKind}:${item.id}`}
                  confirming={confirmFor === `${entityKind}:${item.id}`}
                  onMenu={() => {
                    setConfirmFor(null);
                    setMenuFor(menuFor === `${entityKind}:${item.id}` ? null : `${entityKind}:${item.id}`);
                  }}
                  onEdit={() => setEntityDialog({ kind: entityKind, entity: item })}
                  onRegenerate={() => regenerateSheet(entityKind, item.id)}
                  onApprove={() => patchEntity(entityKind, item.id, { approved: !item.approvedAt })}
                  onAngles={() => regenerateSheet(entityKind, item.id, true)}
                  onConfirmDelete={() => setConfirmFor(`${entityKind}:${item.id}`)}
                  onDelete={() => removeEntity(entityKind, item.id)}
                />
              ))}
            </div>
          ) : (
            <div className={styles.grid}>
              <button type="button" className={styles.newTile} onClick={() => setCreationDialog(creationKind)}>
                <span className={styles.plus}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
                </span>
                <h3>{creationKind === "video" ? "Novo vídeo" : "Nova imagem"}</h3>
                <p>
                  {creationKind === "video"
                    ? "Escolha personagens, cenário e gere o clipe"
                    : "Gere um quadro com os personagens do projeto"}
                </p>
              </button>

              {creationItems.map((item) => (
                <CreationCard
                  key={item.id}
                  item={item}
                  busy={busy === `creation:${item.id}`}
                  menuOpen={menuFor === `creation:${item.id}`}
                  confirming={confirmFor === `creation:${item.id}`}
                  onOpen={() => router.push(`/criacao/${item.id}`)}
                  onMenu={() => {
                    setConfirmFor(null);
                    setMenuFor(menuFor === `creation:${item.id}` ? null : `creation:${item.id}`);
                  }}
                  onConfirmDelete={() => setConfirmFor(`creation:${item.id}`)}
                  onDelete={() => removeCreation(item.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {entityDialog && (
        <CharacterDialog
          projectId={project.id}
          kind={entityDialog.kind}
          entity={entityDialog.entity}
          imageModels={catalog.image}
          defaultModel={defaults.imageModel}
          onClose={() => setEntityDialog(null)}
          onSaved={(warning) => {
            setEntityDialog(null);
            if (warning) setNotice(warning);
            router.refresh();
          }}
        />
      )}

      {newEpisode && <NewEpisodeDialog projectId={project.id} onClose={() => setNewEpisode(false)} />}

      {creationDialog && (
        <NewCreationDialog
          projectId={project.id}
          kind={creationDialog}
          catalog={catalog}
          defaults={defaults}
          characters={characters}
          scenarios={scenarios}
          refs={refs}
          imageCreations={images}
          onClose={() => setCreationDialog(null)}
        />
      )}
    </div>
  );
}

function EntityCard({
  item,
  kind,
  busy,
  menuOpen,
  confirming,
  onMenu,
  onEdit,
  onRegenerate,
  onApprove,
  onAngles,
  onConfirmDelete,
  onDelete,
}: {
  item: EntityItem;
  kind: EntityKind;
  /** O que está acontecendo com este cartão agora. */
  busy: string | null;
  menuOpen: boolean;
  confirming: boolean;
  onMenu: () => void;
  onEdit: () => void;
  onRegenerate: () => void;
  onApprove: () => void;
  onAngles: () => void;
  onConfirmDelete: () => void;
  onDelete: () => void;
}) {
  const shape = kind === "character" ? styles.thumbTall : styles.thumbWide;

  return (
    <article className={styles.card}>
      <button type="button" className={styles.cardOpen} onClick={onEdit}>
        <div className={`${styles.thumb} ${shape}`}>
          {item.sheetPath && !item.voiceOnly ? (
            <img src={`/api/files/${item.sheetPath}`} alt={`Folha de ${item.name}`} />
          ) : (
            <div className={styles.placeholder}>
              {item.refs.length > 0 && (
                <div className={styles.refStrip}>
                  {item.refs.slice(0, 3).map((r) => (
                    <img key={r.id} src={`/api/files/${r.path}`} alt={r.label ?? ""} />
                  ))}
                </div>
              )}
              {item.voiceOnly ? "só voz" : "folha não gerada"}
            </div>
          )}
        </div>
        <div>
          <h3 className={styles.cardName}>{item.name}</h3>
          <div className={styles.cardSub}>
            {item.refs.length} {item.refs.length === 1 ? "referência" : "referências"}
            {item.approvedAt ? <span className={styles.approved}> · aprovado</span> : null}
          </div>
        </div>
      </button>

      {busy && (
        <div className={styles.busy}>
          <span className={styles.spinner} />
          {busy}
        </div>
      )}

      <div className={styles.cardMenu} data-hub-menu>
        <button
          type="button"
          className={styles.menuBtn}
          aria-label={`Opções de ${item.name}`}
          aria-expanded={menuOpen}
          onClick={onMenu}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
        </button>
        {menuOpen && (
          <div className={styles.menuPop}>
            <button type="button" onClick={onEdit}>Editar</button>
            {!item.voiceOnly && (
              <button type="button" disabled={Boolean(busy)} onClick={onRegenerate}>
                {item.sheetPath ? "Regerar folha" : "Gerar folha"}
              </button>
            )}
            {item.sheetPath && !item.voiceOnly && (
              <button type="button" disabled={Boolean(busy)} onClick={onApprove}>
                {item.approvedAt ? "Desfazer aprovação" : "Aprovar folha"}
              </button>
            )}
            {kind === "character" && item.sheetPath && !item.voiceOnly && (
              <button type="button" disabled={Boolean(busy)} onClick={onAngles}>
                {item.turnaroundPath ? "Regerar ângulos" : "Gerar ângulos"}
              </button>
            )}
            {confirming ? (
              <button type="button" className={styles.danger} disabled={Boolean(busy)} onClick={onDelete}>
                Confirmar exclusão?
              </button>
            ) : (
              <button type="button" className={styles.danger} onClick={onConfirmDelete}>
                Excluir
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function CreationCard({
  item,
  busy,
  menuOpen,
  confirming,
  onOpen,
  onMenu,
  onConfirmDelete,
  onDelete,
}: {
  item: CreationItem;
  busy: boolean;
  menuOpen: boolean;
  confirming: boolean;
  onOpen: () => void;
  onMenu: () => void;
  onConfirmDelete: () => void;
  onDelete: () => void;
}) {
  const v = item.currentVersion;
  const cover = v?.posterPath ?? (item.kind === "image" ? v?.filePath : null);
  const pending = v?.status === "pending" || v?.status === "running";

  return (
    <article className={styles.card}>
      <button type="button" className={styles.cardOpen} onClick={onOpen}>
        <div className={`${styles.thumb} ${styles.thumbWide}`}>
          {cover ? (
            <img src={`/api/files/${cover}`} alt={item.name} />
          ) : (
            <div className={styles.placeholder}>
              {item.kind === "video" ? (
                <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="2" y="5" width="14" height="14" rx="2" /><path d="M22 8l-6 4 6 4V8z" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 15l5-4 4 3 3-2 6 4" /></svg>
              )}
              {pending ? "gerando…" : "sem prévia"}
            </div>
          )}
        </div>
        <div>
          <h3 className={styles.cardName}>{item.name}</h3>
          <div className={`${styles.cardSub} ${styles.cardFoot}`}>
            <span>
              {item.versionCount} {item.versionCount === 1 ? "versão" : "versões"}
            </span>
            {pending && <span className={styles.running}>gerando…</span>}
            {v?.status === "failed" && <span className={styles.failed}>falhou</span>}
            {item.costUsd ? <span>{formatUsd(item.costUsd)}</span> : null}
          </div>
        </div>
      </button>

      {busy && (
        <div className={styles.busy}>
          <span className={styles.spinner} />
          excluindo…
        </div>
      )}

      <div className={styles.cardMenu} data-hub-menu>
        <button
          type="button"
          className={styles.menuBtn}
          aria-label={`Opções de ${item.name}`}
          aria-expanded={menuOpen}
          onClick={onMenu}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" /></svg>
        </button>
        {menuOpen && (
          <div className={styles.menuPop}>
            {confirming ? (
              <button type="button" className={styles.danger} disabled={busy} onClick={onDelete}>
                {busy ? "Excluindo…" : "Confirmar exclusão?"}
              </button>
            ) : (
              <button type="button" className={styles.danger} onClick={onConfirmDelete}>
                Excluir
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
