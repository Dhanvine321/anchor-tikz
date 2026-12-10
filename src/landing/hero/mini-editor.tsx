"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "@/lib/cn";
import { TOK_CLASS } from "../highlight";
import { codeLines } from "../code-lines";
import {
  INITIAL_MODEL,
  VIEW,
  anchorName,
  anchorPoint,
  borderPoint,
  changedRange,
  generate,
  inferRel,
  isValid,
  centreShift,
  fitShift,
  layout,
  nudgeRel,
  relToTikz,
  withRel,
  type Box,
  type HeroModel,
  type Vec,
} from "./engine";

/** The auto-demo: where node b's centre goes (cm), relative to the origin. */
const DEMO: Array<{ to: Vec; move: number; hold: number }> = [
  { to: { x: 3.05, y: 0 }, move: 0, hold: 1.1 },
  { to: { x: 3.65, y: 0 }, move: 1.3, hold: 1.2 }, // right=1.5cm → right=2.1cm
  { to: { x: 3.65, y: 1.3 }, move: 1.2, hold: 1.4 }, // → above right=0.4cm and 2.1cm
  { to: { x: 3.05, y: 0 }, move: 1.3, hold: 1.6 }, // back home
];
const DEMO_GRAB: Vec = { x: 0.35, y: -0.12 };

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const svgY = (y: number) => -y;
const VB = `${VIEW.x} ${-(VIEW.y + VIEW.h)} ${VIEW.w} ${VIEW.h}`;

function boxStyle(b: Box) {
  return {
    left: `${((b.x - b.w / 2 - VIEW.x) / VIEW.w) * 100}%`,
    top: `${((VIEW.y + VIEW.h - (b.y + b.h / 2)) / VIEW.h) * 100}%`,
    width: `${(b.w / VIEW.w) * 100}%`,
    height: `${(b.h / VIEW.h) * 100}%`,
  };
}

const NODE_NAMES: Record<string, string> = { a: "input x", b: "hidden layer σ(Wx+b)", c: "output ŷ" };

export function MiniEditor({ labels }: { labels: Record<string, string> }) {
  const [model, setModel] = useState<HeroModel>(INITIAL_MODEL);
  const { code, lineOf } = useMemo(() => generate(model), [model]);
  // `shift` pans the drawing vertically: during a drag only as much as needed to keep
  // every block in view, and on release it re-centres. Boxes below are in view coordinates.
  const [shift, setShift] = useState(0);
  const shiftRef = useRef(0);
  const boxes = useMemo(() => {
    const raw = layout(model);
    return Object.fromEntries(Object.entries(raw).map(([k, b]) => [k, { ...b, y: b.y + shift }])) as typeof raw;
  }, [model, shift]);
  // Event handlers and the rAF demo read the latest values through refs.
  const modelRef = useRef(model);
  const codeRef = useRef(code);
  useLayoutEffect(() => {
    modelRef.current = model;
    codeRef.current = code;
  }, [model, code]);
  const recentre = useCallback(() => {
    const s = centreShift(layout(modelRef.current));
    shiftRef.current = s;
    setShift(s);
  }, []);

  // `baseline` is the code at the start of the current gesture; the diff against it is what we mark.
  const [baseline, setBaseline] = useState(code);
  const [fading, setFading] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [demo, setDemo] = useState<{ on: boolean; cursor: Vec | null; pressing: boolean }>({
    on: false,
    cursor: null,
    pressing: false,
  });
  const [touched, setTouched] = useState(false);
  const [announce, setAnnounce] = useState("");

  const wrapRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ id: string; grab: Vec; pointerId: number } | null>(null);
  const fadeTimer = useRef<number | undefined>(undefined);
  const keyTimer = useRef<number | undefined>(undefined);

  /** Move node `id` so its centre lands as close as possible to `p`, by changing its relation only. */
  const moveTo = useCallback((id: string, p: Vec) => {
    const m = modelRef.current;
    const node = m.nodes.find((n) => n.id === id);
    if (!node?.rel) return;
    const b = layout(m);
    const rel = inferRel(b[node.rel.of], node, p, node.rel.of);
    const r0 = node.rel;
    if (rel.sx === r0.sx && rel.sy === r0.sy && rel.h === r0.h && rel.v === r0.v) return;
    const next = withRel(m, id, rel);
    const nb = layout(next);
    const s = fitShift(nb, shiftRef.current);
    if (s === null || !isValid(nb, s)) return;
    if (s !== shiftRef.current) {
      shiftRef.current = s;
      setShift(s);
    }
    modelRef.current = next;
    setModel(next);
  }, []);

  const beginGesture = useCallback((id: string) => {
    window.clearTimeout(fadeTimer.current);
    setFading(false);
    setBaseline(codeRef.current);
    setActive(id);
  }, []);

  const endGesture = useCallback(() => {
    window.clearTimeout(fadeTimer.current);
    // Keep the changed characters lit for a moment, then fade them and reset the diff baseline.
    fadeTimer.current = window.setTimeout(() => {
      setActive(null);
      setFading(true);
      fadeTimer.current = window.setTimeout(() => {
        setBaseline(codeRef.current);
        setFading(false);
      }, 1300);
    }, 900);
  }, []);

  const stopDemo = useCallback(() => {
    setTouched(true);
    setDemo((d) => (d.on || d.cursor ? { on: false, cursor: null, pressing: false } : d));
  }, []);

  /* ── Auto demo ──────────────────────────────────────────────────── */
  useEffect(() => {
    if (touched) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return;
    const t = window.setTimeout(() => setDemo({ on: true, cursor: null, pressing: false }), 1000);
    return () => window.clearTimeout(t);
  }, [touched]);

  useEffect(() => {
    if (!demo.on) return;
    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting), { threshold: 0.2 });
    if (rootRef.current) io.observe(rootRef.current);

    const total = DEMO.reduce((s, k) => s + k.move + k.hold, 0);
    let elapsed = 0;
    let last = performance.now();
    let lastSeg = -1;
    let wasMoving = false;
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (visible && !document.hidden) elapsed = (elapsed + dt) % total;

      let t = elapsed;
      let i = 0;
      while (i < DEMO.length && t > DEMO[i].move + DEMO[i].hold) {
        t -= DEMO[i].move + DEMO[i].hold;
        i++;
      }
      i = Math.min(i, DEMO.length - 1);
      const prev = DEMO[(i - 1 + DEMO.length) % DEMO.length].to;
      const k = DEMO[i];
      const moving = t < k.move;
      const f = k.move === 0 ? 1 : ease(Math.min(1, t / k.move));
      const p = { x: prev.x + (k.to.x - prev.x) * f, y: prev.y + (k.to.y - prev.y) * f };

      if (i !== lastSeg) {
        lastSeg = i;
        if (k.move > 0) beginGesture("b");
      }
      if (moving || k.move === 0) moveTo("b", p);
      if (wasMoving && !moving) endGesture();
      wasMoving = moving;

      setDemo((d) => ({ ...d, cursor: { x: p.x + DEMO_GRAB.x, y: p.y + DEMO_GRAB.y }, pressing: moving }));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
    };
  }, [demo.on, beginGesture, endGesture, moveTo]);

  useEffect(
    () => () => {
      window.clearTimeout(fadeTimer.current);
      window.clearTimeout(keyTimer.current);
    },
    [],
  );

  /* ── Pointer dragging ───────────────────────────────────────────── */
  const toCm = (e: PointerEvent): Vec => {
    const r = wrapRef.current!.getBoundingClientRect();
    return {
      x: VIEW.x + ((e.clientX - r.left) / r.width) * VIEW.w,
      y: VIEW.y + VIEW.h - ((e.clientY - r.top) / r.height) * VIEW.h - shiftRef.current,
    };
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0) return;
    stopDemo();
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toCm(e);
    const b = layout(modelRef.current)[id];
    dragRef.current = { id, grab: { x: p.x - b.x, y: p.y - b.y }, pointerId: e.pointerId };
    beginGesture(id);
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const p = toCm(e);
    moveTo(d.id, { x: p.x - d.grab.x, y: p.y - d.grab.y });
  };
  const onPointerUp = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    const rel = modelRef.current.nodes.find((n) => n.id === d.id)?.rel;
    if (rel) setAnnounce(`Node ${d.id} is now ${relToTikz(rel)}`);
    recentre();
    endGesture();
  };

  /* ── Keyboard ───────────────────────────────────────────────────── */
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const dir = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const)[
      e.key as "ArrowLeft"
    ];
    if (!dir) return;
    e.preventDefault();
    stopDemo();
    const m = modelRef.current;
    const node = m.nodes.find((n) => n.id === id);
    if (!node?.rel) return;
    const rel = nudgeRel(node.rel, dir, e.shiftKey ? 0.5 : 0.1);
    const next = withRel(m, id, rel);
    const nb = layout(next);
    const s = fitShift(nb, shiftRef.current);
    if (s === null || !isValid(nb, s)) return;
    shiftRef.current = s;
    setShift(s);
    if (active !== id) beginGesture(id);
    window.clearTimeout(fadeTimer.current);
    modelRef.current = next;
    setModel(next);
    setAnnounce(`Node ${id}: ${relToTikz(rel)}`);
    window.clearTimeout(keyTimer.current);
    keyTimer.current = window.setTimeout(() => {
      recentre();
      endGesture();
    }, 700);
  };

  const reset = () => {
    stopDemo();
    beginGesture("b");
    modelRef.current = INITIAL_MODEL;
    setModel(INITIAL_MODEL);
    shiftRef.current = 0;
    setShift(0);
    endGesture();
  };

  /* ── Derived drawing data ───────────────────────────────────────── */
  const range = changedRange(baseline, code);
  const lines = codeLines(code, range);
  const activeNode = active ? model.nodes.find((n) => n.id === active) : undefined;
  const activeLine = active ? lineOf[active] : -1;
  const changedChars = range ? range[1] - range[0] : 0;

  return (
    <div
      ref={rootRef}
      className="hero-editor relative overflow-hidden rounded-xl border border-rule bg-paper shadow-[0_1px_0_var(--rule),0_24px_60px_-32px_rgb(20_33_61/0.35)]"
    >
      {/* Window chrome */}
      <div className="flex h-10 items-center justify-between gap-3 border-b border-rule bg-paper-2 px-3 font-mono text-xs text-ink-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="size-1.5 rounded-full bg-accent" aria-hidden />
          <span className="truncate text-ink-2">figure-2.tex</span>
          <span className="hidden border-l border-rule pl-2 sm:inline">patch mode</span>
        </div>
        <button
          type="button"
          onClick={reset}
          className="relative inline-flex items-center gap-1.5 rounded px-2 py-1 text-ink-2 after:absolute after:-inset-x-1 after:-inset-y-2.5 after:content-[''] hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <RotateCcw className="size-3" aria-hidden /> Reset
        </button>
      </div>

      <div className="grid lg:grid-cols-[1fr_1.08fr]">
        {/* Canvas */}
        <div className="relative border-b border-rule bg-paper lg:border-r lg:border-b-0">
          <div className="hero-canvas-grid absolute inset-0" aria-hidden />
          <div className="relative flex h-full items-center px-2 py-3 sm:px-4">
            <div
              ref={wrapRef}
              role="group"
              aria-label="Interactive diagram. Use Tab to focus a block, then arrow keys to move it; the TikZ code updates."
              className="relative w-full select-none [container-type:inline-size]"
              style={{ aspectRatio: `${VIEW.w} / ${VIEW.h}` }}
              onPointerDown={stopDemo}
            >
              <svg viewBox={VB} className="absolute inset-0 size-full overflow-visible" aria-hidden>
                <ScaleBar />
                {model.edges.map(([f, t]) => (
                  <Edge key={`${f}-${t}`} from={boxes[f]} to={boxes[t]} />
                ))}
                {activeNode?.rel && (
                  <Dims of={boxes[activeNode.rel.of]} node={boxes[activeNode.id]} rel={activeNode.rel} />
                )}
                {demo.cursor && <DemoCursor p={{ x: demo.cursor.x, y: demo.cursor.y + shift }} pressing={demo.pressing} />}
              </svg>

              {model.nodes.map((n) => {
                const b = boxes[n.id];
                const draggable = !!n.rel;
                const common = cn(
                  "hero-node absolute flex items-center justify-center rounded-[3px] border-[1.5px] bg-paper text-ink",
                  "text-[3cqw] leading-none",
                  active === n.id ? "border-accent" : "border-ink",
                );
                const label = <span dangerouslySetInnerHTML={{ __html: labels[n.id] ?? n.id }} />;
                if (!draggable) {
                  return (
                    <div key={n.id} className={common} style={boxStyle(b)} aria-label={`Block a, ${NODE_NAMES.a}, fixed at the origin`}>
                      {label}
                    </div>
                  );
                }
                return (
                  <button
                    key={n.id}
                    type="button"
                    className={cn(common, "cursor-grab touch-none active:cursor-grabbing hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent")}
                    style={boxStyle(b)}
                    aria-label={`Block ${n.id}, ${NODE_NAMES[n.id]}, ${relToTikz(n.rel!)}. Arrow keys move it.`}
                    onPointerDown={(e) => onPointerDown(e, n.id)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onKeyDown={(e) => onKeyDown(e, n.id)}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <p
            className={cn(
              "pointer-events-none absolute top-2.5 left-3 font-mono text-xs text-muted transition-opacity duration-500",
              touched && "opacity-0",
            )}
            aria-hidden
          >
            ↖ try it: drag a block
          </p>
        </div>

        {/* Code */}
        <div className="relative min-w-0 bg-code-bg">
          <pre
            className="hero-code h-full overflow-x-auto py-3 font-mono text-[11px] leading-[1.75] sm:text-[11.5px]"
            aria-label="Generated TikZ code"
          >
            <code className="block min-w-max">
              {lines.map((segs, li) => (
                <span
                  key={li}
                  className={cn(
                    "flex pr-4 transition-colors duration-300",
                    li === activeLine ? "bg-accent-soft/60" : "bg-transparent",
                  )}
                >
                  <span className="w-9 shrink-0 pr-3 text-right text-muted select-none" aria-hidden>
                    {li + 1}
                  </span>
                  <span className="whitespace-pre">
                    {segs.map((s, si) =>
                      s.mark ? (
                        <mark key={si} className={cn(TOK_CLASS[s.kind], "hero-mark")} data-fade={fading || undefined}>
                          {s.text}
                        </mark>
                      ) : (
                        <span key={si} className={TOK_CLASS[s.kind]}>
                          {s.text}
                        </span>
                      ),
                    )}
                  </span>
                </span>
              ))}
            </code>
          </pre>
        </div>
      </div>

      {/* Status bar */}
      <div className="flex h-8 items-center justify-between gap-3 border-t border-rule bg-paper-2 px-3 font-mono text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="text-accent-ink" aria-hidden>
            ✓
          </span>
          Fully understood
        </span>
        <span className="truncate text-right" aria-live="off">
          {changedChars > 0 ? (
            <>
              patch: <span className="text-accent-ink">{changedChars}</span> char{changedChars === 1 ? "" : "s"} changed
            </>
          ) : (
            "0 coordinates, 3 relationships"
          )}
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  );
}

/* ── SVG pieces ───────────────────────────────────────────────────── */

function Edge({ from, to }: { from: Box; to: Box }) {
  const p0 = borderPoint(from, to);
  const p1 = borderPoint(to, from);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;
  const u = { x: dx / len, y: dy / len };
  const n = { x: -u.y, y: u.x };
  // TikZ's default `->` tip ("to"): two curved barbs.
  const L = 0.15;
  const W = 0.1;
  const back = { x: p1.x - u.x * L, y: p1.y - u.y * L };
  const s1 = { x: back.x + n.x * W, y: back.y + n.y * W };
  const s2 = { x: back.x - n.x * W, y: back.y - n.y * W };
  const c1 = { x: back.x + u.x * L * 0.6 + n.x * W * 0.2, y: back.y + u.y * L * 0.6 + n.y * W * 0.2 };
  const c2 = { x: back.x + u.x * L * 0.6 - n.x * W * 0.2, y: back.y + u.y * L * 0.6 - n.y * W * 0.2 };
  return (
    <g className="text-ink" stroke="currentColor" fill="none" strokeWidth={0.028} strokeLinecap="round">
      <line x1={p0.x} y1={svgY(p0.y)} x2={p1.x - u.x * 0.02} y2={svgY(p1.y - u.y * 0.02)} />
      <path
        d={`M${s1.x} ${svgY(s1.y)} Q${c1.x} ${svgY(c1.y)} ${p1.x} ${svgY(p1.y)} Q${c2.x} ${svgY(c2.y)} ${s2.x} ${svgY(s2.y)}`}
        strokeLinejoin="round"
      />
    </g>
  );
}

const fmt = (n: number) => {
  const s = (Math.round(n * 10) / 10).toFixed(1);
  return s.endsWith(".0") ? s.slice(0, -2) : s;
};

/** Dimension lines in technical-drawing style: |←2.1cm→| between the two anchors that `positioning` uses. */
function Dims({ of, node, rel }: { of: Box; node: Box; rel: { sx: number; sy: number; h: number; v: number; of: string } }) {
  const A = anchorPoint(of, rel.sx, rel.sy);
  const B = anchorPoint(node, -rel.sx, -rel.sy);
  const ofAnchor = `${rel.of}.${anchorName(rel.sx as -1 | 0 | 1, rel.sy as -1 | 0 | 1)}`;
  const parts: ReactNode[] = [];
  const tick = (x: number, y: number, key: string) => (
    <line key={key} x1={x - 0.06} y1={svgY(y - 0.06)} x2={x + 0.06} y2={svgY(y + 0.06)} strokeWidth={0.022} />
  );

  if (rel.sx !== 0 && rel.h > 0) {
    const y = rel.sy === 0 ? Math.max(of.y + of.h / 2, node.y + node.h / 2) + 0.32 : B.y;
    const label = rel.sy < 0 ? y - 0.26 : y + 0.13;
    parts.push(
      <g key="h">
        {rel.sy === 0 && (
          <>
            <line x1={A.x} y1={svgY(of.y + of.h / 2 + 0.06)} x2={A.x} y2={svgY(y + 0.08)} className="hero-ext" />
            <line x1={B.x} y1={svgY(node.y + node.h / 2 + 0.06)} x2={B.x} y2={svgY(y + 0.08)} className="hero-ext" />
          </>
        )}
        <line x1={A.x} y1={svgY(y)} x2={B.x} y2={svgY(y)} strokeWidth={0.018} />
        {tick(A.x, y, "t1")}
        {tick(B.x, y, "t2")}
        <text x={(A.x + B.x) / 2} y={svgY(label)} textAnchor="middle" className="hero-dim-label">
          {fmt(rel.h)}cm
        </text>
      </g>,
    );
  }
  if (rel.sy !== 0 && rel.v > 0) {
    const x = rel.sx === 0 ? Math.max(of.x + of.w / 2, node.x + node.w / 2) + 0.32 : A.x;
    parts.push(
      <g key="v">
        <line x1={x} y1={svgY(A.y)} x2={x} y2={svgY(B.y)} strokeWidth={0.018} />
        {tick(x, A.y, "t3")}
        {tick(x, B.y, "t4")}
        <text
          x={rel.sx === 0 ? x + 0.12 : x - 0.12}
          y={svgY((A.y + B.y) / 2) + 0.08}
          textAnchor={rel.sx === 0 ? "start" : "end"}
          className="hero-dim-label"
        >
          {fmt(rel.v)}cm
        </text>
      </g>,
    );
  }

  return (
    <g className="hero-dims text-accent" stroke="currentColor" fill="none">
      {parts}
      {/* The two anchors that define the relation. */}
      <circle cx={A.x} cy={svgY(A.y)} r={0.06} className="fill-accent" stroke="var(--paper)" strokeWidth={0.02} />
      <circle cx={B.x} cy={svgY(B.y)} r={0.06} className="fill-accent" stroke="var(--paper)" strokeWidth={0.02} />
      <text
        x={A.x + (rel.sx >= 0 ? -0.08 : 0.08)}
        y={svgY(A.y) + (rel.sy > 0 ? -0.13 : 0.3)}
        textAnchor={rel.sx >= 0 ? "end" : "start"}
        className="hero-anchor-label"
      >
        {ofAnchor}
      </text>
    </g>
  );
}

function ScaleBar() {
  const x0 = VIEW.x + 0.35;
  const y = VIEW.y + 0.35;
  return (
    <g className="text-muted" stroke="currentColor" strokeWidth={0.016} fill="none" opacity={0.8}>
      <line x1={x0} y1={svgY(y)} x2={x0 + 1} y2={svgY(y)} />
      <line x1={x0} y1={svgY(y - 0.07)} x2={x0} y2={svgY(y + 0.07)} />
      <line x1={x0 + 1} y1={svgY(y - 0.07)} x2={x0 + 1} y2={svgY(y + 0.07)} />
      <text x={x0 + 0.5} y={svgY(y) - 0.12} textAnchor="middle" className="hero-scale-label">
        1 cm
      </text>
    </g>
  );
}

function DemoCursor({ p, pressing }: { p: Vec; pressing: boolean }) {
  return (
    <g transform={`translate(${p.x} ${svgY(p.y)}) scale(0.42)`}>
      {pressing && <circle r={0.32} className="fill-accent/20" />}
      <path
        d="M0 0 L0 0.95 L0.24 0.73 L0.42 1.1 L0.56 1.04 L0.39 0.68 L0.7 0.68 Z"
        className="fill-ink"
        stroke="var(--paper)"
        strokeWidth={0.07}
        strokeLinejoin="round"
      />
    </g>
  );
}
