"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import styles from "./shell.module.css";

export function Sidebar({ projectCount }: { projectCount?: number }) {
  const pathname = usePathname();
  const router = useRouter();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  }

  return (
    <aside className={styles.sidebar}>
      <Link className={styles.brand} href="/projetos">
        <span className={styles.dot} />
        <span className={styles.brandText}>VideoStudio <span className={styles.aiInline}>IA</span></span>
      </Link>

      <Link className={styles.newBtn} href="/projetos?novo=1">
        <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        <span className={styles.navLabel}>Novo projeto</span>
      </Link>

      <nav className={styles.navGroup}>
        <Link
          className={`${styles.navItem} ${pathname.startsWith("/projetos") ? styles.navItemActive : ""}`}
          href="/projetos"
        >
          <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></svg>
          <span className={styles.navLabel}>Projetos</span>
          {typeof projectCount === "number" && <span className={styles.count}>{projectCount}</span>}
        </Link>
        <Link
          className={`${styles.navItem} ${pathname.startsWith("/configuracoes") ? styles.navItemActive : ""}`}
          href="/configuracoes"
        >
          <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" strokeLinecap="round" /></svg>
          <span className={styles.navLabel}>Config</span>
        </Link>
      </nav>

      <nav className={`${styles.navGroup} ${styles.logout}`}>
        <button className={styles.navItem} onClick={logout} type="button">
          <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg>
          <span className={styles.navLabel}>Sair</span>
        </button>
      </nav>
    </aside>
  );
}
