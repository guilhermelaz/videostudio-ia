"use client";

import { useRef, useState } from "react";
import type { Catalog } from "@/lib/models";
import type { Defaults } from "@/lib/settings";
import { Sidebar } from "@/components/shell/Sidebar";
import shell from "@/components/shell/shell.module.css";
import { AgentsSection } from "./AgentsSection";
import styles from "./config.module.css";

type Props = {
  catalog: Catalog;
  initialDefaults: Defaults;
  hasApiKey: boolean;
  totalCostUsd: number;
  projectCount: number;
  mcpTokenCreatedAt: number | null;
  skills: { name: string; description: string }[];
};

export function ConfigView({
  catalog,
  initialDefaults,
  hasApiKey,
  totalCostUsd,
  projectCount,
  mcpTokenCreatedAt,
  skills,
}: Props) {
  const [defaults, setDefaults] = useState<Defaults>(initialDefaults);
  const [saveHint, setSaveHint] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function save(next: Defaults) {
    setDefaults(next);
    setSaveHint("salvando…");
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ defaults: next }),
      });
      setSaveHint(res.ok ? "salvo · agora" : "erro ao salvar");
    }, 500);
  }

  return (
    <div className={shell.app}>
      <Sidebar projectCount={projectCount} />

      <div className={shell.main}>
        <header className={shell.topbar}>
          <h1>Configurações</h1>
        </header>

        <div className={styles.content}>
          <section>
            <div className={styles.sectionTitle}>
              <h2>OpenRouter</h2>
              <span className={styles.hint}>uma chave só cobre imagem e vídeo</span>
            </div>
            <div className={`${styles.status} ${hasApiKey ? styles.statusOk : styles.statusWarn}`}>
              {hasApiKey ? (
                <>
                  <strong>Chave configurada.</strong> As gerações vão para a OpenRouter e são
                  cobradas na sua conta.
                </>
              ) : (
                <>
                  <strong>Sem chave.</strong> O app está em <em>modo teste</em>: as imagens saem
                  carimbadas e os vídeos são clipes sintéticos. Defina{" "}
                  <code>OPENROUTER_API_KEY</code> no arquivo <code>.env</code> e reinicie o
                  servidor.
                </>
              )}
            </div>
          </section>

          <section>
            <div className={styles.sectionTitle}>
              <h2>Modelos padrão</h2>
              <span className={styles.hint}>usados quando você cria algo novo</span>
              {saveHint && <span className={styles.saveHint}>{saveHint}</span>}
            </div>

            <div className={styles.rows}>
              <label className={styles.row}>
                <span>Vídeo</span>
                <select
                  value={defaults.videoModel}
                  onChange={(e) => save({ ...defaults, videoModel: e.target.value })}
                >
                  {catalog.video.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.hint}
                    </option>
                  ))}
                </select>
              </label>

              <label className={styles.row}>
                <span>Imagem</span>
                <select
                  value={defaults.imageModel}
                  onChange={(e) => save({ ...defaults, imageModel: e.target.value })}
                >
                  {catalog.image.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} — {m.hint}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <p className={styles.note}>
              Preço por segundo é estimativa da OpenRouter e varia por resolução e áudio. O custo
              real de cada geração aparece na versão depois que ela fica pronta.
            </p>
          </section>

          <AgentsSection createdAt={mcpTokenCreatedAt} skills={skills} />

          <section>
            <div className={styles.sectionTitle}>
              <h2>Gasto acumulado</h2>
              <span className={styles.hint}>soma de todas as gerações registradas</span>
            </div>
            <p className={styles.total}>US$ {totalCostUsd.toFixed(4)}</p>
          </section>
        </div>
      </div>
    </div>
  );
}
