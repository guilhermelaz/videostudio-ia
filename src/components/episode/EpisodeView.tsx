"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { EpisodeDetail, EpisodeEntity, SceneDetail } from "@/lib/episodes";
import type { Catalog } from "@/lib/models";
import type { Defaults } from "@/lib/settings";
import { Sidebar } from "@/components/shell/Sidebar";
import shell from "@/components/shell/shell.module.css";
import form from "@/components/project/project.module.css";
import { sheetKey, useSheetQueue, type SheetJob } from "@/components/project/useSheetQueue";
import { fileUrl, isDetail, seconds, send, usd } from "./api";
import { EpisodeDialog, ExportDialog, GenerateDialog, SceneDialog } from "./EpisodeDialogs";
import { EpisodePlayer, type PlayerClip } from "./EpisodePlayer";
import { Notes } from "./Notes";
import { SceneCard } from "./SceneCard";
import styles from "./episode.module.css";

type Props = { initial: EpisodeDetail; catalog: Catalog; defaults: Defaults; projectCount: number };

type Open =
  | { type: "episode" }
  | { type: "export" }
  | { type: "scene"; scene: SceneDetail | null }
  | { type: "generate"; scene: SceneDetail; kind: "image" | "video" }
  | null;

export function EpisodeView({ initial, catalog, defaults, projectCount }: Props) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [open, setOpen] = useState<Open>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { episode, project, scenes, characters, scenarios, notes, issues, board, budget } = detail;
  const url = `/api/episodes/${episode.id}`;

  const refresh = useCallback(async () => {
    const data = await send("GET", url).catch(() => null);
    if (isDetail(data)) setDetail(data);
  }, [url]);

  const sheets = useSheetQueue(project.id, refresh, setNotice);

  const pending = scenes.some((s) => s.image.pending || s.video.pending);
  useEffect(() => {
    // um agente pode estar mexendo agora: sem geração em curso, consulta mais devagar
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, pending ? 10_000 : 20_000);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  /** Lança o erro: quem chama é um diálogo, que o mostra no próprio lugar. */
  const save = useCallback(
    async (method: string, path: string, body?: unknown) => {
      const data = await send(method, path, body);
      if (isDetail(data)) setDetail(data);
      else await refresh();
    },
    [refresh],
  );

  const act = useCallback(
    async (method: string, path: string, body?: unknown) => {
      setBusy(true);
      setNotice(null);
      try {
        await save(method, path, body);
        return true;
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "Não consegui concluir.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [save],
  );

  function move(scene: SceneDetail, step: -1 | 1) {
    const order = scenes.map((s) => s.id);
    const at = order.indexOf(scene.id);
    [order[at], order[at + step]] = [order[at + step], order[at]];
    void act("PATCH", url, { order });
  }

  /** Um PATCH por folha; a tela só recarrega no fim. */
  async function approveAll(items: SheetJob[]) {
    setBusy(true);
    setNotice(null);
    try {
      for (const item of items) await send("PATCH", entityUrl(project.id, item), { approved: true });
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Não consegui aprovar.");
    } finally {
      await refresh();
      setBusy(false);
    }
  }

  async function removeEpisode() {
    if (!confirmDelete) return setConfirmDelete(true);
    try {
      await send("DELETE", url);
      router.push(`/projeto/${project.id}`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Não consegui excluir.");
    }
  }

  const clips = useMemo<PlayerClip[]>(
    () =>
      scenes.flatMap((s) => {
        const v = s.video.approved ?? s.video.current;
        if (!v?.filePath) return [];
        return [{
          sceneId: s.id,
          number: s.number,
          title: s.title,
          path: v.filePath,
          poster: v.posterPath,
          start: s.trimStart,
          end: s.trimEnd,
          approved: s.video.approved?.id === v.id,
          length: Math.max((s.trimEnd ?? s.duration) - s.trimStart, 0),
        }];
      }),
    [scenes],
  );

  const usedCast = new Set(scenes.flatMap((s) => [...s.characterIds, ...s.shots.map((x) => x.speakerId ?? 0)]));
  const usedSets = new Set(scenes.map((s) => s.scenarioId));
  const cast = characters.filter((c) => usedCast.has(c.id));
  const sets = scenarios.filter((s) => usedSets.has(s.id));
  const entities = [
    ...cast.filter((c) => !c.voiceOnly).map((item) => ({ kind: "character" as const, item })),
    ...sets.map((item) => ({ kind: "scenario" as const, item })),
  ].map(({ kind, item }) => ({ job: { kind, id: item.id }, item }));
  const idle = entities.filter((e) => !sheets.status[sheetKey(e.job)]);
  const missingSheets = idle.filter((e) => !e.item.sheetPath).map((e) => e.job);
  const toApprove = idle.filter((e) => e.item.sheetPath && !e.item.approvedAt).map((e) => e.job);
  const total = scenes.reduce((sum, s) => sum + s.duration, 0);
  const scriptErrors = issues.some((i) => i.level === "erro");
  const general = issues.filter((i) => i.sceneId === null);
  const doneSteps = board.lines.filter((l) => l.done).length;

  return (
    <div className={shell.app}>
      <Sidebar projectCount={projectCount} />
      <div className={shell.main}>
        <header className={shell.topbar}>
          <div className={styles.heading}>
            <Link href={`/projeto/${project.id}`} className={styles.back}>{project.name}</Link>
            <h1>Ep. {episode.number}: {episode.title}</h1>
          </div>
          <div className={shell.topbarActions}>
            <button type="button" className={form.export} onClick={() => setOpen({ type: "export" })}>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
              <span className={form.exportLabel}>Exportar timeline</span>
            </button>
          </div>
        </header>

        <div className={styles.layout}>
          <aside className={styles.side}>
            <section className={styles.next} aria-live="polite">
              <p className={styles.nextLabel}>Próximo passo</p>
              <p className={styles.nextText}>{board.nextStep}</p>
              <progress max={board.lines.length} value={doneSteps} aria-label="Etapas prontas" />
              <ul className={styles.board}>
                {board.lines.map((l) => (
                  <li key={l.key} className={l.done ? styles.boardDone : ""}>
                    <span>{l.label}</span>
                    <span>{l.value}</span>
                  </li>
                ))}
              </ul>
            </section>

            {clips.length > 0 && <EpisodePlayer clips={clips} aspectRatio={episode.aspectRatio} />}

            <section className={`${styles.panel} ${styles.agents}`}>
              <h2>Agentes</h2>
              <label className={form.check}>
                <input
                  type="checkbox"
                  checked={episode.gateMode === "review"}
                  disabled={busy}
                  onChange={(e) => act("PATCH", url, { gateMode: e.target.checked ? "review" : "auto" })}
                />
                Esperar minha aprovação em cada etapa
              </label>
              {episode.gateMode === "auto" && (
                <p className={form.warn}>Os agentes geram sem esperar você, até o teto de gasto.</p>
              )}
              <Budget budget={budget} busy={busy} onSave={(value) => act("PATCH", `/api/projects/${project.id}`, { agentBudgetUsd: value })} />
              <p className={form.hint}>O teto vale para o projeto inteiro e só conta o que os agentes geram. Total das cenas deste episódio: {usd(detail.costUsd)}.</p>
            </section>
          </aside>

          <div className={styles.body}>
            {notice && (
              <div className={`${form.notice} ${styles.notice}`} role="alert">
                <span>{notice}</span>
                <button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)}>
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
              </div>
            )}

            <section className={styles.panel}>
              <div className={styles.panelHead}>
                <h2>Roteiro</h2>
                <span className={episode.scriptApprovedAt ? styles.tagOk : styles.tag}>
                  {episode.scriptApprovedAt ? "aprovado" : "a aprovar"}
                </span>
                <div className={styles.panelActions}>
                  <button type="button" className={styles.textBtn} onClick={() => setOpen({ type: "episode" })}>Editar</button>
                  {scenes.length > 0 && (
                    <button
                      type="button"
                      className={episode.scriptApprovedAt ? styles.smallBtn : styles.approveBtn}
                      disabled={busy || (!episode.scriptApprovedAt && scriptErrors)}
                      title={scriptErrors ? "Corrija os erros do roteiro antes" : undefined}
                      onClick={() => act("PATCH", url, { scriptApproved: !episode.scriptApprovedAt })}
                    >
                      {episode.scriptApprovedAt ? "Desfazer aprovação" : "Aprovar roteiro"}
                    </button>
                  )}
                </div>
              </div>
              <p className={styles.logline}>{episode.logline || "Ainda sem a frase do conflito."}</p>
              <dl className={styles.facts}>
                <div><dt>Duração</dt><dd>{seconds(total)} de {episode.targetSeconds}s</dd></div>
                <div><dt>Formato</dt><dd>{episode.aspectRatio}</dd></div>
                <div className={styles.factWide}><dt>Estilo</dt><dd>{episode.style || "não definido"}</dd></div>
                <div className={styles.factWide}><dt>Gancho</dt><dd>{episode.cliffhanger || "não definido"}</dd></div>
                {episode.synopsis && <div className={styles.factWide}><dt>Sinopse</dt><dd>{episode.synopsis}</dd></div>}
              </dl>
              {general.length > 0 && (
                <ul className={styles.issues}>
                  {general.map((i, n) => <li key={n} className={i.level === "erro" ? styles.issueError : ""}>{i.message}</li>)}
                </ul>
              )}
              <Notes targetType="script" targetId={episode.id} notes={notes.filter((n) => n.targetType === "script")} act={act} />
            </section>

            {cast.length + sets.length > 0 && (
              <section className={styles.panel}>
                <div className={styles.panelHead}>
                  <h2>Elenco e cenários</h2>
                  <div className={styles.panelActions}>
                    <Link className={styles.textBtn} href={`/projeto/${project.id}`}>Abrir no projeto</Link>
                    {missingSheets.length > 1 && (
                      <button type="button" className={styles.smallBtn} title="Cada folha é cobrada na sua conta da OpenRouter" onClick={() => sheets.enqueue(missingSheets)}>
                        Gerar as {missingSheets.length} folhas que faltam
                      </button>
                    )}
                    {toApprove.length > 1 && (
                      <button type="button" className={styles.approveBtn} disabled={busy} onClick={() => approveAll(toApprove)}>
                        Aprovar as {toApprove.length} folhas
                      </button>
                    )}
                  </div>
                </div>
                <div className={styles.cast}>
                  {cast.map((c) => (
                    <CastCard key={`c${c.id}`} kind="character" item={c} projectId={project.id} generating={sheets.status[`character:${c.id}`]} onGenerate={sheets.enqueue} busy={busy} act={act} notes={notes.filter((n) => n.targetType === "character" && n.targetId === c.id)} />
                  ))}
                  {sets.map((s) => (
                    <CastCard key={`s${s.id}`} kind="scenario" item={s} projectId={project.id} generating={sheets.status[`scenario:${s.id}`]} onGenerate={sheets.enqueue} busy={busy} act={act} notes={notes.filter((n) => n.targetType === "scenario" && n.targetId === s.id)} />
                  ))}
                </div>
              </section>
            )}

            <div className={styles.scenesHead}>
              <h2>Cenas</h2>
              <button type="button" className={styles.smallBtn} onClick={() => setOpen({ type: "scene", scene: null })}>Nova cena</button>
            </div>
            {scenes.length === 0 && (
              <p className={styles.empty}>
                Nenhuma cena ainda. Peça a um agente conectado para escrever o roteiro, ou crie a primeira cena aqui.
              </p>
            )}
            {scenes.map((s, i) => (
              <SceneCard
                key={s.id}
                scene={s}
                first={i === 0}
                last={i === scenes.length - 1}
                characters={characters}
                scenarioName={scenarios.find((x) => x.id === s.scenarioId)?.name ?? null}
                notes={notes.filter((n) => n.targetType === "scene" && n.targetId === s.id)}
                issues={issues.filter((x) => x.sceneId === s.id)}
                busy={busy}
                act={act}
                onEdit={() => setOpen({ type: "scene", scene: s })}
                onMove={(step) => move(s, step)}
                onGenerate={(kind) => setOpen({ type: "generate", scene: s, kind })}
              />
            ))}

            <button type="button" className={`${styles.textBtn} ${styles.dangerText} ${styles.deleteEpisode}`} onClick={removeEpisode} onBlur={() => setConfirmDelete(false)}>
              {confirmDelete ? "Confirmar: excluir o episódio e o roteiro?" : "Excluir episódio"}
            </button>
          </div>
        </div>
      </div>

      {open?.type === "episode" && <EpisodeDialog detail={detail} save={save} onClose={() => setOpen(null)} />}
      {open?.type === "export" && <ExportDialog episodeId={episode.id} onClose={() => setOpen(null)} />}
      {open?.type === "scene" && (
        <SceneDialog episodeId={episode.id} scene={open.scene} characters={characters} scenarios={scenarios} save={save} onClose={() => setOpen(null)} />
      )}
      {open?.type === "generate" && (
        <GenerateDialog kind={open.kind} scene={open.scene} catalog={catalog} defaults={defaults} save={save} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

function entityUrl(projectId: number, { kind, id }: SheetJob) {
  return `/api/projects/${projectId}/${kind === "character" ? "characters" : "scenarios"}/${id}`;
}

function CastCard({
  kind,
  item,
  projectId,
  notes,
  generating,
  onGenerate,
  busy,
  act,
}: {
  kind: "character" | "scenario";
  item: EpisodeEntity;
  projectId: number;
  notes: EpisodeDetail["notes"];
  /** O que está sendo gerado agora neste cartão, se houver. */
  generating?: string;
  onGenerate: (jobs: SheetJob[]) => void;
  busy: boolean;
  act: (method: string, url: string, body?: unknown) => Promise<boolean>;
}) {
  const url = entityUrl(projectId, { kind, id: item.id });

  if (item.voiceOnly) {
    return (
      <div className={styles.castCard}>
        <div className={`${styles.castThumb} ${styles.castWide}`}><span className={styles.mediaEmpty}>só voz</span></div>
        <div className={styles.castInfo}>
          <h3>{item.name}</h3>
          <p className={form.hint}>Narração: não aparece na imagem, então não precisa de folha.</p>
          <Notes targetType={kind} targetId={item.id} notes={notes} act={act} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.castCard}>
      <div className={`${styles.castThumb} ${kind === "scenario" ? styles.castWide : ""}`}>
        {item.sheetPath ? (
          <a href={fileUrl(item.sheetPath)} target="_blank" rel="noreferrer"><img src={fileUrl(item.sheetPath)} alt={`Folha de ${item.name}`} /></a>
        ) : (
          <span className={styles.mediaEmpty}>sem folha</span>
        )}
        {generating && <div className={styles.mediaBusy}><span className={form.spinner} />{generating}</div>}
      </div>
      <div className={styles.castInfo}>
        <h3>{item.name}</h3>
        <span className={item.approvedAt ? styles.tagOk : styles.tag}>{item.approvedAt ? "aprovado" : item.sheetPath ? "a aprovar" : "sem folha"}</span>
        <div className={styles.mediaActions}>
          {item.sheetPath ? (
            <button type="button" className={item.approvedAt ? styles.smallBtn : styles.approveBtn} disabled={busy || Boolean(generating)} onClick={() => act("PATCH", url, { approved: !item.approvedAt })}>
              {item.approvedAt ? "Desfazer" : "Aprovar"}
            </button>
          ) : (
            <button type="button" className={styles.smallBtn} disabled={Boolean(generating)} onClick={() => onGenerate([{ kind, id: item.id }])}>Gerar folha</button>
          )}
          {kind === "character" && item.approvedAt && !item.turnaroundPath && (
            <button type="button" className={styles.smallBtn} disabled={Boolean(generating)} onClick={() => onGenerate([{ kind, id: item.id, angulos: true }])}>Gerar ângulos</button>
          )}
          {item.turnaroundPath && <a className={styles.textBtn} href={fileUrl(item.turnaroundPath)} target="_blank" rel="noreferrer">Ver ângulos</a>}
        </div>
        <Notes targetType={kind} targetId={item.id} notes={notes} act={act} />
      </div>
    </div>
  );
}

function Budget({ budget, busy, onSave }: { budget: EpisodeDetail["budget"]; busy: boolean; onSave: (value: number) => Promise<boolean> }) {
  const [value, setValue] = useState(String(budget.limit));
  useEffect(() => setValue(String(budget.limit)), [budget.limit]);
  const parsed = Number(value.replace(",", "."));
  const dirty = Number.isFinite(parsed) && value.trim() !== "" && parsed !== budget.limit;

  return (
    <form
      className={styles.budget}
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) void onSave(parsed);
      }}
    >
      <label>
        <span>Teto de gasto (US$)</span>
        <input inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
      </label>
      {dirty ? (
        <button type="submit" className={styles.smallBtn} disabled={busy}>Salvar</button>
      ) : (
        <span className={styles.budgetLeft}>{usd(budget.spent)} usados</span>
      )}
    </form>
  );
}
