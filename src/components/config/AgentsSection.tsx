"use client";

import { useEffect, useState } from "react";
import form from "@/components/project/project.module.css";
import styles from "./config.module.css";

const PLACEHOLDER = "SEU_TOKEN";

/** Conexão MCP: endereço, token (mostrado uma vez só) e as skills para baixar. */
export function AgentsSection({ createdAt, skills }: { createdAt: number | null; skills: { name: string; description: string }[] }) {
  const [since, setSince] = useState(createdAt);
  const [token, setToken] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [confirming, setConfirming] = useState<"rotate" | "revoke" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setOrigin(window.location.origin), []);

  async function change(kind: "rotate" | "revoke") {
    // trocar ou revogar desconecta quem já está usando: pede um segundo clique
    if (since && confirming !== kind) return setConfirming(kind);
    setConfirming(null);
    setBusy(true);
    setError(null);
    const res = await fetch("/api/settings/mcp", { method: kind === "rotate" ? "POST" : "DELETE" }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok) return setError("Não consegui mudar o acesso. Tente novamente.");
    setToken(data?.token ?? null);
    setSince(data?.createdAt ?? null);
  }

  const url = `${origin}/api/mcp`;
  const shown = token ?? PLACEHOLDER;
  const command = `claude mcp add --transport http videostudio ${url} --header "Authorization: Bearer ${shown}"`;
  const json = JSON.stringify(
    { mcpServers: { videostudio: { type: "http", url, headers: { Authorization: `Bearer ${shown}` } } } },
    null,
    2,
  );

  return (
    <section>
      <div className={styles.sectionTitle}>
        <h2>Agentes (MCP)</h2>
        <span className={styles.hint}>agentes criam aqui, você aprova na página do episódio</span>
      </div>

      <div className={`${styles.status} ${since ? styles.statusOk : ""}`}>
        {since ? (
          <><strong>Acesso ligado</strong> desde {new Date(since).toLocaleDateString("pt-BR")}. Quem tem o token cria e gera dentro do teto de gasto de cada projeto.</>
        ) : (
          <><strong>Acesso desligado.</strong> Gere um token para conectar o Claude Code ou outro agente.</>
        )}
      </div>

      <div className={styles.agentActions}>
        <button type="button" className={since ? form.btnGhost : form.btnPrimary} disabled={busy} onClick={() => change("rotate")} onBlur={() => setConfirming(null)}>
          {!since ? "Gerar token" : confirming === "rotate" ? "Confirmar: desconectar os atuais?" : "Trocar token"}
        </button>
        {since && (
          <button type="button" className={form.btnGhost} disabled={busy} onClick={() => change("revoke")} onBlur={() => setConfirming(null)}>
            {confirming === "revoke" ? "Confirmar: desligar acesso?" : "Desligar acesso"}
          </button>
        )}
        <a className={form.btnGhost} href="/api/skills" download>Baixar skills</a>
      </div>
      {error && <p className={form.error} role="alert">{error}</p>}

      {token && (
        <p className={styles.tokenWarn}>O token aparece só agora. Copie um dos blocos abaixo antes de sair desta página.</p>
      )}
      {since && (
        <>
          <Copyable label="Claude Code" text={command} />
          <Copyable label="Outros agentes (JSON)" text={json} />
        </>
      )}

      <details className={styles.skills}>
        <summary>{skills.length} skills incluídas</summary>
        <p className={styles.note}>O agente conectado já lê todas pelo servidor. Baixe só se quiser instalar no seu agente.</p>
        <dl>
          {skills.map((s) => (
            <div key={s.name}><dt>{s.name}</dt><dd>{s.description}</dd></div>
          ))}
        </dl>
      </details>
    </section>
  );
}

function Copyable({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState("Copiar");
  async function copy() {
    const ok = await navigator.clipboard?.writeText(text).then(() => true, () => false);
    setState(ok ? "Copiado" : "Selecione e copie");
    setTimeout(() => setState("Copiar"), 2000);
  }
  return (
    <div className={styles.snippet}>
      <div>
        <span>{label}</span>
        <button type="button" onClick={copy}>{state}</button>
      </div>
      <pre>{text}</pre>
    </div>
  );
}
