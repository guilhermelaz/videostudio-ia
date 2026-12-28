"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SheetJob = { kind: "character" | "scenario"; id: number; angulos?: boolean };

/** O navegador só abre 6 conexões por site: sobra espaço para a página continuar respondendo. */
const MAX_PARALLEL = 4;

export function sheetKey(job: Pick<SheetJob, "kind" | "id">) {
  return `${job.kind}:${job.id}`;
}

/**
 * Gera folhas em paralelo, cada uma com o próprio estado, para que uma geração não
 * trave as outras. O mesmo item nunca entra duas vezes: cada folha é cobrada.
 */
export function useSheetQueue(projectId: number, onDone: () => unknown, onError: (message: string) => void) {
  const [status, setStatus] = useState<Record<string, string>>({});
  const waiting = useRef<SheetJob[]>([]);
  const active = useRef(new Set<string>());
  const running = useRef(0);
  const callbacks = useRef({ onDone, onError });
  useEffect(() => {
    callbacks.current = { onDone, onError };
  });

  const pump = useCallback(() => {
    while (running.current < MAX_PARALLEL && waiting.current.length > 0) {
      const job = waiting.current.shift()!;
      const key = sheetKey(job);
      running.current += 1;
      setStatus((s) => ({ ...s, [key]: job.angulos ? "gerando ângulos…" : "gerando folha…" }));
      void (async () => {
        const path = job.kind === "character" ? "characters" : "scenarios";
        const res = await fetch(`/api/projects/${projectId}/${path}/${job.id}/regenerate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(job.angulos ? { angulos: true } : {}),
        }).catch(() => null);
        if (!res?.ok) {
          const data = await res?.json().catch(() => null);
          callbacks.current.onError(data?.error ?? "Não consegui gerar a folha. Tente novamente.");
        }
        // espera a imagem nova chegar antes de tirar o aviso do cartão
        await Promise.resolve(callbacks.current.onDone()).catch(() => {});
        running.current -= 1;
        active.current.delete(key);
        setStatus((s) => {
          const next = { ...s };
          delete next[key];
          return next;
        });
        pump();
      })();
    }
  }, [projectId]);

  const enqueue = useCallback(
    (jobs: SheetJob[]) => {
      const fresh = jobs.filter((job) => !active.current.has(sheetKey(job)));
      if (fresh.length === 0) return;
      for (const job of fresh) active.current.add(sheetKey(job));
      waiting.current.push(...fresh);
      setStatus((s) => ({ ...s, ...Object.fromEntries(fresh.map((job) => [sheetKey(job), "na fila…"])) }));
      pump();
    },
    [pump],
  );

  return { status, enqueue };
}
