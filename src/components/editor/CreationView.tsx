"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
// só o tipo: `@/lib/creation` é server-only, o import some na compilação
import type { CreationSettings } from "@/lib/creation";
import type {
  ChatMessage,
  Creation,
  CreationLink,
  Project,
  ProjectRef,
  Version,
} from "@/lib/db/schema";
import type { Catalog } from "@/lib/models";
import { CanvasStage, type CanvasStageHandle } from "./CanvasStage";
import {
  ChatPanel,
  clampSettings,
  type CharacterWithRefs,
  type ChatAttachment,
  type LinkSelection,
  type ScenarioWithRefs,
} from "./ChatPanel";
import { VideoStage, type VideoStageHandle } from "./VideoStage";
import styles from "./editor.module.css";

type Props = {
  creation: Creation;
  project: Project;
  versions: Version[];
  messages: ChatMessage[];
  links: CreationLink[];
  characters: CharacterWithRefs[];
  scenarios: ScenarioWithRefs[];
  refs: ProjectRef[];
  catalog: Catalog;
};

function linkIds(links: CreationLink[], type: CreationLink["targetType"]): number[] {
  return links.filter((l) => l.targetType === type && l.role === "reference").map((l) => l.targetId);
}

export function CreationView({
  creation: initialCreation,
  project,
  versions: initialVersions,
  messages: initialMessages,
  links,
  characters,
  scenarios,
  refs,
  catalog,
}: Props) {
  const [creation, setCreation] = useState(initialCreation);
  const [name, setName] = useState(initialCreation.name);
  const [saveState, setSaveState] = useState("salvo");
  const [versions, setVersions] = useState<Version[]>(initialVersions);
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [currentId, setCurrentId] = useState<number | null>(
    initialCreation.currentVersionId ?? initialVersions[initialVersions.length - 1]?.id ?? null,
  );
  const [sending, setSending] = useState(false);
  const [settings, setSettings] = useState<CreationSettings>(() =>
    clampSettings(initialCreation.kind, catalog, parseSettings(initialCreation.settings)),
  );
  const [selection, setSelection] = useState<LinkSelection>(() => ({
    characterIds: linkIds(links, "character"),
    scenarioIds: linkIds(links, "scenario"),
    refIds: linkIds(links, "ref"),
  }));
  // quadro capturado do vídeo que vai como primeiro quadro da próxima geração
  const [frame, setFrame] = useState<{ png: string; continuation: boolean } | null>(null);
  // no mobile só cabe um painel por vez; a barra inferior alterna entre eles.
  // Abre no chat (a função principal); ao gerar/carregar versão volta pro palco.
  const [mobileTab, setMobileTab] = useState<"canvas" | "chat">("chat");

  const canvasRef = useRef<CanvasStageHandle>(null);
  const videoRef = useRef<VideoStageHandle>(null);
  const nameTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isVideo = creation.kind === "video";
  const current = useMemo(
    () => versions.find((v) => v.id === currentId) ?? null,
    [versions, currentId],
  );
  const versionsById = useMemo(() => new Map(versions.map((v) => [v.id, v])), [versions]);
  const hasPending = useMemo(
    () => versions.some((v) => v.status === "pending" || v.status === "running"),
    [versions],
  );

  useEffect(() => {
    return () => {
      if (nameTimer.current) clearTimeout(nameTimer.current);
      if (settingsTimer.current) clearTimeout(settingsTimer.current);
    };
  }, []);

  /** Enquanto houver job aberto o servidor avança a fila a cada visita ao /status. */
  useEffect(() => {
    if (!hasPending) return;
    let alive = true;
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/creations/${creation.id}/status`);
        if (!res.ok) return;
        const data = await res.json();
        if (!alive || !data) return;
        if (Array.isArray(data.versions)) setVersions(data.versions);
        if (Array.isArray(data.messages)) setMessages(data.messages);
        if (data.creation) setCreation(data.creation);
      } catch {
        // rede instável: a próxima batida do poll tenta de novo
      }
    }, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [hasPending, creation.id]);

  async function patchCreation(body: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await fetch(`/api/creations/${creation.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  function onNameChange(value: string) {
    setName(value);
    setSaveState("salvando…");
    if (nameTimer.current) clearTimeout(nameTimer.current);
    nameTimer.current = setTimeout(async () => {
      const ok = await patchCreation({ name: value });
      setSaveState(ok ? "salvo · agora" : "erro ao salvar");
    }, 800);
  }

  function changeSettings(next: CreationSettings) {
    setSettings(next);
    if (settingsTimer.current) clearTimeout(settingsTimer.current);
    settingsTimer.current = setTimeout(() => {
      patchCreation({ settings: next });
    }, 600);
  }

  function changeSelection(next: LinkSelection) {
    setSelection(next);
    // a API espera os arrays completos, não um delta
    patchCreation({
      characterIds: next.characterIds,
      scenarioIds: next.scenarioIds,
      refIds: next.refIds,
    });
  }

  function applyVersion(v: Version) {
    setCurrentId(v.id);
    patchCreation({ currentVersionId: v.id });
  }

  async function send(text: string, attachments: ChatAttachment[] = []) {
    if (sending) return;
    setSending(true);
    const optimistic: ChatMessage = {
      id: -Date.now(),
      creationId: creation.id,
      role: "user",
      content: text,
      versionId: null,
      error: null,
      createdAt: Date.now(),
    };
    setMessages((m) => [...m, optimistic]);

    try {
      const annotationPng = isVideo
        ? null
        : await canvasRef.current?.flatten().catch(() => null);

      const res = await fetch(`/api/creations/${creation.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: text,
          settings,
          annotationPng: annotationPng ?? undefined,
          firstFramePng: frame?.png ?? undefined,
          continuation: frame?.continuation ? true : undefined,
          attachments: attachments.length > 0 ? attachments : undefined,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setMessages((m) => [
          ...m,
          {
            id: -Date.now() - 1,
            creationId: creation.id,
            role: "ai",
            content: data?.error ?? "Não consegui gerar. Tente novamente.",
            versionId: null,
            error: data?.error ?? "erro",
            createdAt: Date.now(),
          },
        ]);
        return;
      }
      if (data.userMessage) {
        setMessages((m) => m.map((msg) => (msg.id === optimistic.id ? data.userMessage : msg)));
      }
      if (data.version) {
        // vídeo chega `running` (202) e é o poll que completa; imagem já vem pronta
        setVersions((v) => [...v, data.version]);
        setCurrentId(data.version.id);
        canvasRef.current?.clearAnnotations();
        setFrame(null);
        setMobileTab("canvas"); // no mobile, revela o resultado assim que chega
      }
      if (data.aiMessage) setMessages((m) => [...m, data.aiMessage]);
      setSaveState("salvo · agora");
    } catch {
      setMessages((m) => [
        ...m,
        {
          id: -Date.now() - 2,
          creationId: creation.id,
          role: "ai",
          content: "Falha de conexão com o servidor. Tente novamente.",
          versionId: null,
          error: "conexão",
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function retryLast() {
    const last = [...messages].reverse().find((m) => m.role === "user" && m.content.trim());
    if (last) send(last.content);
  }

  const stageLabel = isVideo ? "Vídeo" : "Imagem";

  return (
    <div className={styles.app}>
      <header className={styles.topbar}>
        <Link className={styles.back} href={`/projeto/${creation.projectId}`} aria-label="Voltar ao projeto">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M15 6l-6 6 6 6" /></svg>
          <span className={styles.backLabel}>{project.name}</span>
        </Link>
        <div className={styles.projectTitle}>
          <input
            value={name}
            aria-label="Nome da criação"
            onChange={(e) => onNameChange(e.target.value)}
          />
          <span className={styles.saveState}>{saveState}</span>
        </div>
        <div className={styles.topSpacer} />
        <a
          className={styles.btnPrimary}
          href={current ? `/api/creations/${creation.id}/export?version=${current.number}` : "#"}
          aria-disabled={current ? undefined : true}
          download
        >
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v12m0 0l-4-4m4 4l4-4M5 20h14" /></svg>
          Exportar
        </a>
      </header>

      <div className={styles.workspace} data-tab={mobileTab}>
        {isVideo ? (
          <VideoStage
            ref={videoRef}
            version={current}
            versions={versions}
            onApplyVersion={applyVersion}
            onUseFrame={(png, continuation) => {
              setFrame({ png, continuation });
              setMobileTab("chat");
            }}
            onRetry={retryLast}
          />
        ) : (
          <CanvasStage
            ref={canvasRef}
            version={current}
            versions={versions}
            onApplyVersion={applyVersion}
          />
        )}
        <ChatPanel
          kind={creation.kind}
          messages={messages}
          versionsById={versionsById}
          currentNumber={current?.number ?? null}
          sending={sending}
          generating={hasPending}
          onSend={send}
          onLoadVersion={(v) => {
            applyVersion(v);
            setMobileTab("canvas");
          }}
          catalog={catalog}
          settings={settings}
          onSettingsChange={changeSettings}
          characters={characters}
          scenarios={scenarios}
          refs={refs}
          selection={selection}
          onSelectionChange={changeSelection}
          frameChip={frame ? (frame.continuation ? "último quadro" : "quadro capturado") : null}
          hasLinkedFrame={links.some((l) => l.role === "first_frame")}
          onClearFrame={() => setFrame(null)}
        />
      </div>

      <nav className={styles.mobileBar} role="tablist" aria-label="Alternar painel">
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "canvas"}
          className={`${styles.mobileTab} ${mobileTab === "canvas" ? styles.mobileTabActive : ""}`}
          onClick={() => setMobileTab("canvas")}
        >
          {isVideo ? (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2" y="6" width="14" height="12" rx="2" /><path d="M16 11l6-3v8l-6-3z" /></svg>
          ) : (
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 15l5-4 4 3 3-2 6 4" /></svg>
          )}
          {stageLabel}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "chat"}
          className={`${styles.mobileTab} ${mobileTab === "chat" ? styles.mobileTabActive : ""}`}
          onClick={() => setMobileTab("chat")}
        >
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z" /></svg>
          Chat
          {(sending || hasPending) && <span className={styles.mobileTabDot} />}
        </button>
      </nav>
    </div>
  );
}

function parseSettings(raw: string | null): Partial<CreationSettings> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Partial<CreationSettings>) : null;
  } catch {
    return null;
  }
}
