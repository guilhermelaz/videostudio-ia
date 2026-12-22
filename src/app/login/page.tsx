"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import styles from "./login.module.css";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [alert, setAlert] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setAlert(null);
    if (!email.includes("@")) { setAlert("Informe um e-mail válido."); return; }
    if (password.length < 6) { setAlert("A senha precisa ter ao menos 6 caracteres."); return; }
    setSending(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (res.ok) {
        router.push("/projetos");
        return;
      }
      const data = await res.json().catch(() => null);
      setAlert(data?.error ?? "E-mail ou senha incorretos.");
    } catch {
      setAlert("Falha de conexão. Tente novamente.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className={styles.wrap}>
      <main className={styles.card}>
        <span className={styles.brand}>
          <span className={styles.dot} />
          VideoStudio <span className={styles.aiInline}>IA</span>
        </span>

        <form onSubmit={onSubmit} noValidate>
          <div className={`${styles.alert} ${alert ? styles.alertShow : ""}`} role="alert">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" /><path d="M12 8v5M12 16v.01" />
            </svg>
            <span>{alert}</span>
          </div>

          <div className={styles.field} style={{ marginTop: 4 }}>
            <label htmlFor="email">E-mail</label>
            <input
              className={styles.input} type="email" id="email" name="email"
              placeholder="voce@canal.com" autoComplete="email" required autoFocus
              value={email}
              onChange={(e) => { setEmail(e.target.value); setAlert(null); }}
            />
          </div>

          <div className={styles.field} style={{ marginTop: 12 }}>
            <label htmlFor="password">Senha</label>
            <input
              className={styles.input} type="password" id="password" name="password"
              placeholder="••••••••" autoComplete="current-password" required minLength={6}
              value={password}
              onChange={(e) => { setPassword(e.target.value); setAlert(null); }}
            />
          </div>

          <button type="submit" className={styles.btn} style={{ marginTop: 16 }} disabled={sending}>
            {sending ? "Entrando…" : "Entrar"}
          </button>
        </form>

        <p className={styles.foot}>e-mail e senha ficam no arquivo .env</p>
      </main>
    </div>
  );
}
