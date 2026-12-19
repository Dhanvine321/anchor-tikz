"use client";
import "katex/dist/katex.min.css";
import "./editor.css";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  Circle,
  Code2,
  Copy,
  Download,
  Eraser,
  FileCode2,
  FilePlus2,
  FolderOpen,
  Hand,
  Image as ImageIcon,
  Keyboard,
  LayoutTemplate,
  Link2,
  Maximize,
  MousePointer2,
  MoveUpRight,
  PenLine,
  Redo2,
  Settings,
  Sparkles,
  Trash2,
  Spline,
  Square,
  Type,
  Undo2,
  Wand2,
} from "lucide-react";
import { cleanEdits } from "@/core/codegen/clean";
import { applyEdits } from "@/core/document";
import { Button, Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger, Tab, TabList, TabPanel, Tabs, Tip, TooltipProvider } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { AnchorMark } from "@/components/anchor-mark";
import { cn } from "@/lib/cn";
import { Canvas } from "./canvas/Canvas";
import { CodePane } from "./code/CodePane";
import { AiDialog, ImportDialog, MlpDialog, ProjectsDialog, SettingsDialog, ShortcutsDialog, TemplatesDialog } from "./dialogs";
import { download, fileBase, snippet, standalone, toPng, toSvg, withPreamble } from "./export";
import { clearMeasureCache } from "./measure";
import { Properties } from "./panels/Properties";
import { Styles } from "./panels/Styles";
import { clearProjects, listProjects, loadProject, newId, readPref, readShareHash, saveProject, shareUrl, writePref } from "./persist";
import { useShortcuts } from "./shortcuts";
import { useEditor, type Tool } from "./store";
import { BLANK, loadTemplate } from "./templates";
import { fitView, zoomBy } from "./viewport";

const EMPTY = BLANK;

export const STARTER = String.raw`\tikzset{
  block/.style={draw, rounded corners=2pt, fill=blue!8, minimum width=2cm, minimum height=9mm},
}
\begin{tikzpicture}[node distance=1.5cm, >=Stealth]
  % Drag a node: Anchor rewrites the relationship, not coordinates.
  \node[block] (input) {Input $x$};
  \node[block, right=of input] (hidden) {$\sigma(Wx+b)$};
  \node[block, right=of hidden] (output) {Output $\hat{y}$};
  \draw[->] (input) -- (hidden);
  \draw[->] (hidden) -- (output);
\end{tikzpicture}
`;

const TOOLS: { id: Tool; icon: React.ComponentType<{ className?: string }>; label: string; key: string }[] = [
  { id: "select", icon: MousePointer2, label: "Select", key: "V" },
  { id: "node", icon: Type, label: "Node / text", key: "N" },
  { id: "rect", icon: Square, label: "Rectangle node", key: "R" },
  { id: "circle", icon: Circle, label: "Circle / ellipse", key: "C" },
  { id: "edge", icon: MoveUpRight, label: "Edge (drag node → node)", key: "E" },
  { id: "line", icon: PenLine, label: "Path / line", key: "L" },
  { id: "bezier", icon: Spline, label: "Bézier curve", key: "B" },
  { id: "pan", icon: Hand, label: "Pan", key: "H / Space" },
];

const initialLoad: { started: boolean; done: Promise<void> } = { started: false, done: Promise.resolve() };

export default function EditorApp() {
  useShortcuts();
  const [ready, setReady] = useState(false);

  // Initial load: share link → template → last project → starter.
  // Guarded so it runs once per page load: React StrictMode (dev) mounts effects
  // twice, and the first run strips the #d= hash, so a second run would
  // overwrite the shared diagram with the last project / starter.
  useEffect(() => {
    if (initialLoad.started) {
      void initialLoad.done.then(() => setReady(true));
      return;
    }
    initialLoad.started = true;
    let resolveDone!: () => void;
    initialLoad.done = new Promise<void>((r) => (resolveDone = r));
    (async () => {
      const s = useEditor.getState();
      const shared = readShareHash(location.hash);
      const tpl = new URLSearchParams(location.search).get("template");
      if (shared) {
        s.load(shared.source, { name: shared.name, id: newId() });
        history.replaceState(null, "", "/editor");
      } else if (tpl) {
        const t = loadTemplate(tpl);
        if (t) s.load(t.source, { name: t.title, id: newId() });
        else s.load(STARTER, { name: "Untitled diagram", id: newId() });
        history.replaceState(null, "", "/editor");
      } else {
        const last = (await listProjects())[0];
        const p = last ? await loadProject(last.id) : null;
        if (p) s.load(p.source, { name: p.name, id: p.id });
        else s.load(STARTER, { name: "Untitled diagram", id: newId() });
      }
      // This load happens before the autosave effect below subscribes, so save
      // explicitly; otherwise a shared/template diagram is lost on reload until edited.
      if (shared || tpl) {
        const st = useEditor.getState();
        void saveProject({ id: st.projectId, name: st.projectName, source: st.source });
      }
      setReady(true);
      resolveDone();
      requestAnimationFrame(() => fitView(48, true));
    })();
  }, []);

  // A share link pasted into an already-open editor tab only changes the hash.
  // Open it as a new diagram (the current one stays in Open recent, and undo works).
  useEffect(() => {
    const onHash = () => {
      const shared = readShareHash(location.hash);
      if (!shared) return;
      const s = useEditor.getState();
      s.load(shared.source, { name: shared.name, id: newId(), keepHistory: true });
      history.replaceState(null, "", "/editor");
      const st = useEditor.getState();
      void saveProject({ id: st.projectId, name: st.projectName, source: st.source });
      st.notify(`Opened shared diagram "${shared.name}"`);
      requestAnimationFrame(() => fitView(48, true));
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Re-measure labels once fonts (KaTeX) finish loading.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const again = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        clearMeasureCache();
        useEditor.getState().rebuild();
      }, 50);
    };
    document.fonts?.ready.then(again);
    document.fonts?.addEventListener?.("loadingdone", again);
    return () => document.fonts?.removeEventListener?.("loadingdone", again);
  }, []);

  // Autosave (debounced) to IndexedDB.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const unsub = useEditor.subscribe((s, prev) => {
      if (!s.projectId || (s.source === prev.source && s.projectName === prev.projectName)) return;
      clearTimeout(t);
      t = setTimeout(() => void saveProject({ id: s.projectId, name: s.projectName, source: s.source }), 600);
    });
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, []);

  return (
    <TooltipProvider>
      <div className="flex h-dvh flex-col overflow-hidden bg-paper text-ink">
        <TopBar />
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <ToolRail />
          <Workspace ready={ready} />
        </div>
        <StatusBar />
        <Toast />
        <Dialogs />
      </div>
    </TooltipProvider>
  );
}

function Workspace({ ready }: { ready: boolean }) {
  // The editor never renders on the server, so prefs can be read during the first render.
  const [width, setWidth] = useState(() => readPref("panelWidth", 440));
  const [tab, setTab] = useState(() => readPref("panelTab", "code"));
  const drag = useRef<{ x: number; w: number } | null>(null);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
      <main className="relative min-h-[45vh] min-w-0 flex-1 md:min-h-0" aria-label="Canvas">
        {ready && <Canvas />}
        <ZoomControls />
      </main>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize panel"
        tabIndex={0}
        className="hidden w-1.5 shrink-0 cursor-col-resize border-l border-rule bg-paper-2 hover:bg-accent/30 md:block"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, w: width };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const w = Math.min(900, Math.max(300, drag.current.w - (e.clientX - drag.current.x)));
          setWidth(w);
        }}
        onPointerUp={() => {
          drag.current = null;
          writePref("panelWidth", width);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") setWidth((w) => Math.min(900, w + 20));
          if (e.key === "ArrowRight") setWidth((w) => Math.max(300, w - 20));
        }}
      />
      <aside className="flex h-[45vh] min-h-0 shrink-0 flex-col border-t border-rule bg-paper md:h-auto md:w-[var(--panel-w)] md:border-t-0" style={{ ["--panel-w" as string]: `${width}px` }}>
        <Tabs
          value={tab}
          onValueChange={(v) => {
            setTab(v);
            writePref("panelTab", v);
          }}
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabList>
            <Tab value="code">Code</Tab>
            <Tab value="properties">Properties</Tab>
            <Tab value="styles">Styles</Tab>
          </TabList>
          <TabPanel value="code" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
            {ready && <CodePane />}
          </TabPanel>
          <TabPanel value="properties" className="min-h-0 flex-1 overflow-auto">
            <Properties />
          </TabPanel>
          <TabPanel value="styles" className="min-h-0 flex-1 overflow-auto">
            <Styles />
          </TabPanel>
        </Tabs>
      </aside>
    </div>
  );
}

function ZoomControls() {
  const zoom = useEditor((s) => s.view.zoom);
  return (
    <div className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-lg border border-[#d8d3c5] bg-white/95 p-0.5 text-[#14213d] shadow-sm">
      <button className="size-7 rounded hover:bg-black/5" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.2)}>
        −
      </button>
      <button className="h-7 min-w-12 rounded px-1 font-mono text-[11px] hover:bg-black/5" aria-label="Zoom to fit" onClick={() => fitView()}>
        {Math.round((zoom / 1.6) * 100)}%
      </button>
      <button className="size-7 rounded hover:bg-black/5" aria-label="Zoom in" onClick={() => zoomBy(1.2)}>
        +
      </button>
      <Tip label="Zoom to fit" shortcut="Ctrl 0" side="top">
        <button className="flex size-7 items-center justify-center rounded hover:bg-black/5" aria-label="Fit diagram" onClick={() => fitView()}>
          <Maximize className="size-3.5" />
        </button>
      </Tip>
    </div>
  );
}

function ToolRail() {
  const tool = useEditor((s) => s.tool);
  return (
    <nav aria-label="Tools" className="flex shrink-0 gap-0.5 overflow-x-auto border-b border-rule bg-paper p-1 md:flex-col md:border-b-0 md:border-r">
      {TOOLS.map((t) => (
        <Tip key={t.id} label={t.label} shortcut={t.key} side="right">
          <Button size="icon" aria-label={t.label} aria-pressed={tool === t.id} data-active={tool === t.id} onClick={() => useEditor.getState().setTool(t.id)} className={cn(tool === t.id && "text-accent-ink")}>
            <t.icon className="size-4" />
          </Button>
        </Tip>
      ))}
    </nav>
  );
}

function TopBar() {
  const name = useEditor((s) => s.projectName);
  const past = useEditor((s) => s.past.length);
  const future = useEditor((s) => s.future.length);
  const st = useEditor.getState;
  const copy = async (text: string, msg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      st().notify(msg);
    } catch {
      st().notify("Clipboard unavailable: use Download instead.", "error");
    }
  };
  const makeClean = () => {
    const s = st();
    const errs = s.doc.diagram.diagnostics.filter((d) => d.severity === "error");
    if (errs.length) {
      const first = [...errs].sort((a, b) => a.from - b.from)[0];
      const line = s.source.slice(0, first.from).split("\n").length;
      s.notify(`Can't clean yet: fix the syntax error on line ${line} first (${first.message}).${errs.length > 1 ? ` ${errs.length - 1} more after it.` : ""}`, "error");
      return;
    }
    let edits;
    try {
      edits = cleanEdits(s.doc);
    } catch {
      s.notify("Couldn't clean this code. Nothing was changed.", "error");
      return;
    }
    if (applyEdits(s.source, edits) === s.source) {
      s.notify("Already clean: nothing to change.");
      return;
    }
    s.dispatch(edits, { origin: "command" });
    s.notify("Cleaned: named nodes, relative placement, shared styles. Comments and raw code kept. Undo to compare.");
  };
  return (
    // On phones the toolbar is wider than the screen: it scrolls sideways instead of squashing its buttons.
    <header className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b border-rule bg-paper px-2 [scrollbar-width:none] *:shrink-0 [&::-webkit-scrollbar]:hidden">
      <Link href="/" className="mr-1 flex items-center gap-1.5 rounded-md px-1.5 py-1 hover:bg-ink/5" aria-label="Anchor home">
        <AnchorMark className="size-5 text-ink" />
        <span className="hidden font-serif text-lg leading-none sm:inline">Anchor</span>
      </Link>
      <input
        aria-label="Project name"
        value={name}
        onChange={(e) => st().set({ projectName: e.target.value })}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="h-7 w-36 min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-[13px] font-medium text-ink outline-none hover:border-rule focus:border-accent sm:w-56"
      />
      <div className="mx-1 h-5 w-px bg-rule" />
      <Tip label="Undo" shortcut="Ctrl Z">
        <Button size="icon" aria-label="Undo" disabled={!past} onClick={() => st().undo()}>
          <Undo2 className="size-4" />
        </Button>
      </Tip>
      <Tip label="Redo" shortcut="Ctrl Shift Z">
        <Button size="icon" aria-label="Redo" disabled={!future} onClick={() => st().redo()}>
          <Redo2 className="size-4" />
        </Button>
      </Tip>
      <div className="mx-1 h-5 w-px bg-rule" />
      <Menu>
        <MenuTrigger asChild>
          <Button aria-label="Project menu">
            <FolderOpen className="size-4" />
            <span className="hidden lg:inline">File</span>
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem
            onSelect={() => {
              st().load(EMPTY, { name: "Untitled diagram", id: newId() });
            }}
          >
            <FilePlus2 className="size-4" /> New diagram
          </MenuItem>
          <MenuItem onSelect={() => st().set({ dialog: "projects" })}>
            <FolderOpen className="size-4" /> Open recent…
          </MenuItem>
          <MenuItem onSelect={() => st().set({ dialog: "import" })}>
            <FileCode2 className="size-4" /> Import / paste TikZ…
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            onSelect={async () => {
              const n = (await listProjects()).filter((p) => p.id !== st().projectId).length;
              if (n === 0) return st().notify("No other saved diagrams in this browser");
              if (!confirm(`Delete ${n} saved diagram${n === 1 ? "" : "s"} from this browser? The one open now is kept. This can't be undone.`)) return;
              await clearProjects(st().projectId);
              st().notify(`Cleared ${n} saved diagram${n === 1 ? "" : "s"}`);
            }}
          >
            <Trash2 className="size-4" /> Clear saved diagrams…
          </MenuItem>
        </MenuContent>
      </Menu>
      <Button onClick={() => st().set({ dialog: "templates" })}>
        <LayoutTemplate className="size-4" />
        <span className="hidden lg:inline">Templates</span>
      </Button>
      <Tip label="Refactor into semantic TikZ (named nodes, positioning, styles)">
        <Button onClick={makeClean}>
          <Wand2 className="size-4" />
          <span className="hidden md:inline">Make it clean</span>
        </Button>
      </Tip>
      <Button onClick={() => st().set({ dialog: "ai" })}>
        <Sparkles className="size-4" />
        <span className="hidden lg:inline">AI</span>
      </Button>
      <Tip label="Clear the canvas and code (undo with Ctrl Z)">
        <Button
          aria-label="Clear diagram"
          onClick={() => {
            // No confirm popup (some browsers and embedded views block it): clearing can be undone.
            if (st().source === EMPTY) return;
            st().load(EMPTY, { name: st().projectName, id: st().projectId, keepHistory: true });
            st().notify("Cleared. Undo with Ctrl+Z to bring it back.");
          }}
        >
          <Eraser className="size-4" />
          <span className="hidden lg:inline">Clear</span>
        </Button>
      </Tip>
      <div className="flex-1" />
      <Menu>
        <MenuTrigger asChild>
          <Button variant="outline">
            <Download className="size-4" />
            <span className="hidden sm:inline">Export</span>
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuLabel>TikZ</MenuLabel>
          <MenuItem onSelect={() => copy(snippet(st().doc), "Copied tikzpicture")}>
            <Copy className="size-4" /> Copy tikzpicture
          </MenuItem>
          <MenuItem onSelect={() => copy(withPreamble(st().doc), "Copied with \\usepackage / \\usetikzlibrary lines")}>
            <Code2 className="size-4" /> Copy with preamble
          </MenuItem>
          <MenuItem onSelect={() => download(`${fileBase(st().projectName)}.tex`, standalone(st().doc), "text/x-tex")}>
            <FileCode2 className="size-4" /> Download standalone .tex
          </MenuItem>
          <MenuSeparator />
          <MenuLabel>Image (Anchor renderer)</MenuLabel>
          <MenuItem
            onSelect={async () => {
              const { svg } = await toSvg(st().doc, { inlineFonts: true });
              download(`${fileBase(st().projectName)}.svg`, svg, "image/svg+xml");
            }}
          >
            <ImageIcon className="size-4" /> Download SVG
          </MenuItem>
          <MenuItem
            onSelect={async () => {
              try {
                download(`${fileBase(st().projectName)}.png`, await toPng(st().doc), "image/png");
              } catch {
                st().notify("PNG export isn't supported in this browser; use SVG.", "error");
              }
            }}
          >
            <ImageIcon className="size-4" /> Download PNG
          </MenuItem>
        </MenuContent>
      </Menu>
      <Tip label="Copy a share link (the diagram lives in the URL; nothing is uploaded)">
        <Button variant="accent" onClick={() => copy(shareUrl(st().projectName, st().source), "Share link copied. The diagram is inside the link itself.")}>
          <Link2 className="size-4" />
          <span className="hidden sm:inline">Share</span>
        </Button>
      </Tip>
      <Tip label="Keyboard shortcuts" shortcut="?">
        <Button size="icon" aria-label="Keyboard shortcuts" onClick={() => st().set({ dialog: "shortcuts" })} className="hidden sm:inline-flex">
          <Keyboard className="size-4" />
        </Button>
      </Tip>
      <Tip label="Settings (AI keys)">
        <Button size="icon" aria-label="Settings" onClick={() => st().set({ dialog: "settings" })}>
          <Settings className="size-4" />
        </Button>
      </Tip>
      <ThemeToggle className="size-8" />
    </header>
  );
}

function StatusBar() {
  const cursor = useEditor((s) => s.cursor);
  const zoom = useEditor((s) => s.view.zoom);
  const snap = useEditor((s) => s.snap);
  const doc = useEditor((s) => s.doc);
  const rawBlocks = doc.diagram.items.filter((i): i is Extract<typeof i, { type: "opaque" }> => i.type === "opaque");
  const opaque = rawBlocks.length;
  const errors = doc.diagram.diagnostics.filter((d) => d.severity === "error").length;
  const loops = doc.diagram.foreachs.length;
  const [showRaw, setShowRaw] = useState(false);
  const lineOf = (pos: number) => doc.source.slice(0, pos).split("\n").length;
  const CM = 28.45274;
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 border-t border-rule bg-paper px-3 font-mono text-[11px] text-muted" aria-label="Status">
      <span className="w-32 tabular-nums">{cursor ? `x ${(cursor.x / CM).toFixed(2)}  y ${(cursor.y / CM).toFixed(2)} cm` : "—"}</span>
      <span className="hidden sm:inline">{Math.round((zoom / 1.6) * 100)}%</span>
      <button className="rounded px-1 hover:bg-ink/5 hover:text-ink" onClick={() => useEditor.getState().set({ snap: !snap })} aria-pressed={snap}>
        snap {snap ? "on" : "off"}
      </button>
      <span className="flex-1" />
      {errors > 0 ? (
        <span className="text-accent-ink">
          ✕ {errors} syntax error{errors > 1 ? "s" : ""}
        </span>
      ) : opaque > 0 ? (
        <span className="relative">
          <button className="rounded px-1 text-ink-2 hover:bg-ink/5 hover:text-ink" onClick={() => setShowRaw(!showRaw)} aria-expanded={showRaw}>
            ⚠ {opaque} block{opaque > 1 ? "s" : ""} kept as raw code {showRaw ? "▾" : "▸"}
          </button>
          {showRaw && (
            <div className="absolute bottom-7 right-0 z-30 w-[min(28rem,90vw)] rounded-md border border-rule bg-paper p-2 font-sans text-xs text-ink shadow-lg">
              <p className="mb-1.5 text-[11px] text-muted">Anchor can&apos;t show or edit these on the canvas yet. They stay in your code exactly as written. Click one to see it in the code.</p>
              <ul className="max-h-56 space-y-1 overflow-auto">
                {rawBlocks.map((b) => (
                  <li key={b.id}>
                    <button
                      className="w-full rounded px-1.5 py-1 text-left hover:bg-ink/5"
                      onClick={() => {
                        useEditor.getState().select([b.id]);
                        setShowRaw(false);
                      }}
                    >
                      <span className="font-mono text-[11px] text-muted">line {lineOf(b.src.stmt.from)} · </span>
                      <span className="font-mono text-[11px]">{b.sourceText.replace(/\s+/g, " ").trim().slice(0, 48)}{b.sourceText.length > 48 ? "…" : ""}</span>
                      <span className="block text-[11px] text-ink-2">{b.reason}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </span>
      ) : (
        <span className="text-ink-2">✓ Fully understood{loops ? ` · ${loops} loop${loops > 1 ? "s" : ""} (edit in code)` : ""}</span>
      )}
    </footer>
  );
}

function Toast() {
  const toast = useEditor((s) => s.toast);
  // Keyed by sequence number: each new toast mounts fresh and starts visible.
  return toast ? <ToastItem key={toast.seq} toast={toast} /> : null;
}

function ToastItem({ toast }: { toast: NonNullable<ReturnType<typeof useEditor.getState>["toast"]> }) {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setVisible(false), toast.kind === "error" ? 5000 : 2800);
    return () => clearTimeout(t);
  }, [toast]);
  if (!visible) return null;
  return (
    <div role="status" aria-live="polite" className={cn("fixed bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-lg border px-3 py-2 text-[13px] shadow-lg", toast.kind === "error" ? "border-accent bg-paper text-accent-ink" : "border-rule bg-ink text-paper")}>
      {toast.msg}
    </div>
  );
}

function Dialogs() {
  const dialog = useEditor((s) => s.dialog);
  const close = (o: boolean) => !o && useEditor.getState().set({ dialog: null });
  return (
    <>
      {/* Keyed on open state so each dialog starts from fresh state every time it opens. */}
      <TemplatesDialog open={dialog === "templates"} onOpenChange={close} />
      <ShortcutsDialog open={dialog === "shortcuts"} onOpenChange={close} />
      <ImportDialog key={`import-${dialog === "import"}`} open={dialog === "import"} onOpenChange={close} />
      <ProjectsDialog open={dialog === "projects"} onOpenChange={close} />
      <SettingsDialog key={`settings-${dialog === "settings"}`} open={dialog === "settings"} onOpenChange={close} />
      <AiDialog key={`ai-${dialog === "ai"}`} open={dialog === "ai"} onOpenChange={close} />
      <MlpDialog key={`mlp-${dialog === "mlp"}`} open={dialog === "mlp"} onOpenChange={close} />
    </>
  );
}
