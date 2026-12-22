"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { Version } from "@/lib/db/schema";
import styles from "./editor.module.css";

/** Só valem até a imagem carregar: a proporção real vem dela, não de constante. */
const FALLBACK_W = 1280;
const FALLBACK_H = 720;
const SWATCHES = ["#ffffff", "#3b82f6", "#f59e0b", "#ef4444", "#10b981"];

type Tool = "select" | "text" | "box" | "circle" | "scribble";

type Shape =
  | { id: number; type: "box"; color: string; x: number; y: number; w: number; h: number }
  | { id: number; type: "circle"; color: string; cx: number; cy: number; rx: number; ry: number }
  | { id: number; type: "scribble"; color: string; d: string };

type TextNode = { id: number; value: string; color: string; x: number; y: number };

export type CanvasStageHandle = {
  /** Compõe versão atual + anotações num PNG (data URL) ou null se não há anotações. */
  flatten: () => Promise<string | null>;
  clearAnnotations: () => void;
  hasAnnotations: () => boolean;
};

type Props = {
  version: Version | null;
  versions: Version[];
  onApplyVersion: (v: Version) => void;
};

let nextId = 1;

export const CanvasStage = forwardRef<CanvasStageHandle, Props>(function CanvasStage(
  { version, versions, onApplyVersion },
  ref,
) {
  const areaRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState(SWATCHES[0]);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [texts, setTexts] = useState<TextNode[]>([]);
  const [flyout, setFlyout] = useState<{ left: number; top: number; sx: number; sy: number } | null>(null);
  const [flyoutValue, setFlyoutValue] = useState("");
  const [versionsOpen, setVersionsOpen] = useState(false);
  // espaço de coordenadas das anotações = tamanho natural da imagem carregada
  const [dims, setDims] = useState({ w: FALLBACK_W, h: FALLBACK_H });
  const drawing = useRef<Shape | null>(null);
  const draggingText = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const versionsPopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!versionsPopRef.current) return;
      if (!versionsPopRef.current.contains(e.target as Node)) setVersionsOpen(false);
    }
    if (versionsOpen) document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [versionsOpen]);

  function svgPoint(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const r = svgRef.current!.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * dims.w,
      y: ((e.clientY - r.top) / r.height) * dims.h,
    };
  }

  function onOverlayPointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (tool === "select") return;
    const pt = svgPoint(e);
    if (tool === "text") {
      const area = areaRef.current!.getBoundingClientRect();
      setFlyoutValue("");
      setFlyout({ left: e.clientX - area.left, top: e.clientY - area.top, sx: pt.x, sy: pt.y });
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "box") {
      drawing.current = { id: nextId++, type: "box", color, x: pt.x, y: pt.y, w: 0, h: 0 };
    } else if (tool === "circle") {
      drawing.current = { id: nextId++, type: "circle", color, cx: pt.x, cy: pt.y, rx: 0, ry: 0 };
    } else if (tool === "scribble") {
      drawing.current = { id: nextId++, type: "scribble", color, d: `M ${pt.x} ${pt.y}` };
    }
    if (drawing.current) setShapes((s) => [...s, drawing.current!]);
  }

  function onOverlayPointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const d = drawing.current;
    if (!d) return;
    const pt = svgPoint(e);
    setShapes((list) =>
      list.map((s) => {
        if (s.id !== d.id) return s;
        if (s.type === "box" && d.type === "box") {
          return { ...s, x: Math.min(d.x, pt.x), y: Math.min(d.y, pt.y), w: Math.abs(pt.x - d.x), h: Math.abs(pt.y - d.y) };
        }
        if (s.type === "circle" && d.type === "circle") {
          return { ...s, rx: Math.abs(pt.x - d.cx), ry: Math.abs(pt.y - d.cy) };
        }
        if (s.type === "scribble" && d.type === "scribble") {
          const nd = `${(s as { d: string }).d} L ${pt.x} ${pt.y}`;
          drawing.current = { ...d, d: nd };
          return { ...s, d: nd };
        }
        return s;
      }),
    );
    // box/circle usam o ponto inicial fixo guardado em drawing.current
    if (d.type === "box" || d.type === "circle") return;
  }

  function onOverlayPointerUp() {
    const d = drawing.current;
    drawing.current = null;
    if (!d) return;
    // descarta formas de tamanho desprezível (clique acidental)
    setShapes((list) =>
      list.filter((s) => {
        if (s.id !== d.id) return true;
        if (s.type === "box") return s.w > 4 || s.h > 4;
        if (s.type === "circle") return s.rx > 4 || s.ry > 4;
        return true;
      }),
    );
  }

  function confirmFlyout() {
    if (flyout && flyoutValue.trim()) {
      setTexts((t) => [...t, { id: nextId++, value: flyoutValue.trim(), color, x: flyout.sx, y: flyout.sy }]);
    }
    setFlyout(null);
  }

  function onTextPointerDown(e: React.PointerEvent<SVGTextElement>, t: TextNode) {
    if (tool !== "select") return;
    e.stopPropagation();
    const pt = svgPoint(e);
    draggingText.current = { id: t.id, dx: pt.x - t.x, dy: pt.y - t.y };
    (e.currentTarget as SVGTextElement).setPointerCapture(e.pointerId);
  }

  function onTextPointerMove(e: React.PointerEvent<SVGTextElement>) {
    const drag = draggingText.current;
    if (!drag) return;
    const pt = svgPoint(e);
    setTexts((list) =>
      list.map((t) => (t.id === drag.id ? { ...t, x: pt.x - drag.dx, y: pt.y - drag.dy } : t)),
    );
  }

  function onTextPointerUp() {
    draggingText.current = null;
  }

  function clearAnnotations() {
    setShapes([]);
    setTexts([]);
    drawing.current = null;
  }

  // traço e texto acompanham o tamanho da imagem: 5px numa 4K seria invisível
  const k = dims.w / FALLBACK_W;
  const strokeW = Math.max(2, 5 * k);
  const scribbleW = Math.max(3, 7 * k);
  const fontSize = Math.max(16, Math.round(52 * k));

  useImperativeHandle(ref, () => ({
    clearAnnotations,
    hasAnnotations: () => shapes.length > 0 || texts.length > 0,
    flatten: async () => {
      if ((shapes.length === 0 && texts.length === 0) || !version?.filePath) return null;

      const base = new Image();
      base.src = `/api/files/${version.filePath}`;
      await new Promise((res, rej) => { base.onload = res; base.onerror = rej; });

      const w = base.naturalWidth || dims.w;
      const h = base.naturalHeight || dims.h;
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(base, 0, 0, w, h);

      const esc = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      // viewBox no espaço das anotações, width/height no tamanho real: o SVG reescala sozinho
      const parts = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${dims.w} ${dims.h}">`,
        ...shapes.map((s) => {
          if (s.type === "box") return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="none" stroke="${s.color}" stroke-width="${strokeW}"/>`;
          if (s.type === "circle") return `<ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" fill="none" stroke="${s.color}" stroke-width="${strokeW}"/>`;
          return `<path d="${s.d}" fill="none" stroke="${s.color}" stroke-width="${scribbleW}" stroke-linecap="round" stroke-linejoin="round"/>`;
        }),
        ...texts.map(
          (t) =>
            `<text x="${t.x}" y="${t.y}" fill="${t.color}" font-family="Georgia, serif" font-weight="700" font-size="${fontSize}">${esc(t.value)}</text>`,
        ),
        `</svg>`,
      ];
      const blob = new Blob([parts.join("")], { type: "image/svg+xml" });
      const url = URL.createObjectURL(blob);
      try {
        const over = new Image();
        over.src = url;
        await new Promise((res, rej) => { over.onload = res; over.onerror = rej; });
        ctx.drawImage(over, 0, 0, w, h);
      } finally {
        URL.revokeObjectURL(url);
      }
      return canvas.toDataURL("image/png");
    },
  }));

  const toolButtons: { name: Tool; title: string; icon: React.ReactNode }[] = [
    { name: "select", title: "Selecionar / mover", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M5 3l7 18 2-7 7-2-16-9z" strokeLinejoin="round" /></svg> },
    { name: "text", title: "Adicionar texto", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7V5h16v2M9 5v14M7 19h4" strokeLinecap="round" strokeLinejoin="round" /></svg> },
    { name: "box", title: "Adicionar caixa", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="4" y="5" width="16" height="14" rx="2" /></svg> },
    { name: "circle", title: "Adicionar círculo", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="12" cy="12" r="8" /></svg> },
    { name: "scribble", title: "Rabisco", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 14c3-4 5-4 8 0s5 2 8-3" /></svg> },
  ];

  return (
    <section className={styles.canvasArea} ref={areaRef}>
      <div className={styles.stageWrap} style={{ aspectRatio: `${dims.w} / ${dims.h}` }}>
        <div className={styles.thumb}>
          {version?.filePath && (
            <img
              key={version.id}
              src={`/api/files/${version.filePath}`}
              alt={`Versão v${version.number}`}
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth && img.naturalHeight) {
                  setDims({ w: img.naturalWidth, h: img.naturalHeight });
                }
              }}
            />
          )}
        </div>
        {version && <span className={styles.labelTag}>IA · v{version.number}</span>}
        <svg
          ref={svgRef}
          className={styles.drawOverlay}
          viewBox={`0 0 ${dims.w} ${dims.h}`}
          preserveAspectRatio="none"
          xmlns="http://www.w3.org/2000/svg"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", cursor: tool === "select" ? "default" : "crosshair" }}
          onPointerDown={onOverlayPointerDown}
          onPointerMove={onOverlayPointerMove}
          onPointerUp={onOverlayPointerUp}
          onPointerCancel={onOverlayPointerUp}
        >
          {shapes.map((s) => {
            if (s.type === "box") {
              return <rect key={s.id} x={s.x} y={s.y} width={s.w} height={s.h} fill="none" stroke={s.color} strokeWidth={strokeW} />;
            }
            if (s.type === "circle") {
              return <ellipse key={s.id} cx={s.cx} cy={s.cy} rx={s.rx} ry={s.ry} fill="none" stroke={s.color} strokeWidth={strokeW} />;
            }
            return <path key={s.id} d={s.d} fill="none" stroke={s.color} strokeWidth={scribbleW} strokeLinecap="round" strokeLinejoin="round" />;
          })}
          {texts.map((t) => (
            <text
              key={t.id}
              x={t.x}
              y={t.y}
              fill={t.color}
              fontFamily="'Iowan Old Style', 'Charter', Georgia, serif"
              fontWeight={700}
              fontSize={fontSize}
              style={{ cursor: tool === "select" ? "move" : "inherit", userSelect: "none" }}
              onPointerDown={(e) => onTextPointerDown(e, t)}
              onPointerMove={onTextPointerMove}
              onPointerUp={onTextPointerUp}
              onPointerCancel={onTextPointerUp}
            >
              {t.value}
            </text>
          ))}
        </svg>
      </div>

      {flyout && (
        <div className={styles.textFlyout} style={{ left: flyout.left, top: flyout.top }}>
          <input
            type="text"
            placeholder="Texto…"
            autoFocus
            value={flyoutValue}
            onChange={(e) => setFlyoutValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); confirmFlyout(); }
              if (e.key === "Escape") setFlyout(null);
            }}
          />
          <button type="button" onClick={confirmFlyout}>OK</button>
          <button type="button" onClick={() => setFlyout(null)}>✕</button>
        </div>
      )}

      {versionsOpen && (
        <div className={styles.versionsPop} ref={versionsPopRef}>
          <div className={styles.vpHead}>
            <h4>Versões anteriores</h4>
            <button className={styles.vpClose} aria-label="Fechar" onClick={() => setVersionsOpen(false)}>✕</button>
          </div>
          {versions.map((v) => (
            <button
              key={v.id}
              className={`${styles.vpItem} ${v.id === version?.id ? styles.vpItemActive : ""}`}
              onClick={() => { onApplyVersion(v); setVersionsOpen(false); }}
              type="button"
            >
              {v.filePath ? (
                <img className={styles.mini} src={`/api/files/${v.filePath}`} alt={`v${v.number}`} />
              ) : (
                <span className={`${styles.mini} ${styles.miniBlank}`} aria-hidden="true" />
              )}
              <span className={styles.metaV}><b>v{v.number}</b> · {v.label ?? "gerada"}</span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.tools}>
        {toolButtons.map((t) => (
          <button
            key={t.name}
            className={`${styles.tool} ${tool === t.name ? styles.toolActive : ""}`}
            title={t.title}
            type="button"
            onClick={() => setTool(t.name)}
          >
            {t.icon}
          </button>
        ))}
        <div className={styles.divider} />
        <div className={styles.swatches}>
          {SWATCHES.map((c) => (
            <button
              key={c}
              className={`${styles.swatch} ${color === c ? styles.swatchActive : ""}`}
              style={{ background: c }}
              aria-label={`Cor ${c}`}
              type="button"
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <div className={styles.divider} />
        <button className={styles.tool} title="Limpar tudo" type="button" onClick={clearAnnotations}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
        </button>
        <button
          className={styles.versionsBtn}
          title="Versões anteriores"
          type="button"
          onClick={(e) => { e.stopPropagation(); setVersionsOpen((o) => !o); }}
        >
          <span className={styles.vDot} />Versões
        </button>
      </div>
    </section>
  );
});
