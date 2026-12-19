"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ImageUp, KeyRound, Loader2, Trash2 } from "lucide-react";
import { applyEdits, buildDoc } from "@/core/document";
import { DEFAULT_MLP, generateMlp, normalizeMlp, parseComponent, type MlpParams } from "@/core/components/mlp";
import { parse } from "@/core/tikz/parser";
import { listTemplates, templatesByCategory } from "@/templates";
import { DEFAULT_MODELS, getProvider, type AiImage, type AiSettings } from "@/ai/provider";
import { clearAiSettings, hasKey, loadAiSettings, saveAiSettings } from "@/ai/settings";
import { explainCode, generateDiagram, suggestFix } from "@/ai/pipeline";
import { sketchPrompt, textPrompt } from "@/ai/prompts/v1";
import { Button, Field, Input, Modal, Select } from "@/components/ui";
import { katexMeasurer } from "./measure";
import { deleteProject, listProjects, loadProject, newId, type ProjectMeta } from "./persist";
import { SHORTCUTS } from "./shortcuts";
import { useEditor } from "./store";
import { BLANK, loadTemplate } from "./templates";
import { fitView } from "./viewport";

type P = { open: boolean; onOpenChange: (o: boolean) => void };

const close = () => useEditor.getState().set({ dialog: null });

/* ── Templates ───────────────────────────────────────────────────────────── */

export function TemplatesDialog({ open, onOpenChange }: P) {
  const groups = useMemo(() => templatesByCategory(), []);
  const [q, setQ] = useState("");
  const match = (t: { title: string; description: string; tags: string[] }) => !q || `${t.title} ${t.description} ${t.tags.join(" ")}`.toLowerCase().includes(q.toLowerCase());
  const openTpl = (id: string) => {
    const t = loadTemplate(id);
    if (!t) return;
    useEditor.getState().load(t.source, { name: t.title, id: newId(), keepHistory: true });
    close();
    requestAnimationFrame(() => fitView(48, true));
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Templates" description="Clean, semantic, commented TikZ to start from. Opening one replaces the current diagram (undo brings it back)." wide>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input placeholder="Search templates…" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-xs font-sans" aria-label="Search templates" />
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            close();
            useEditor.getState().set({ dialog: "mlp" });
          }}
        >
          Insert parametric MLP…
        </Button>
      </div>
      <div className="space-y-5">
        {(!q || "blank empty new".includes(q.trim().toLowerCase())) && (
          <section>
            <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">Start</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              <button
                onClick={() => {
                  useEditor.getState().load(BLANK, { name: "Untitled diagram", id: newId(), keepHistory: true });
                  close();
                }}
                className="group rounded-lg border border-dashed border-rule bg-paper p-3 text-left transition hover:border-accent hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-accent"
              >
                <div className="flex items-center gap-2 font-medium text-ink">
                  <span className="size-1.5 rounded-full bg-accent opacity-0 transition group-hover:opacity-100" />
                  Blank diagram
                </div>
                <p className="mt-1 line-clamp-2 text-xs text-ink-2">An empty picture. Draw boxes, then link them.</p>
              </button>
            </div>
          </section>
        )}
        {Object.entries(groups).map(([cat, list]) => {
          const shown = list.filter(match);
          if (!shown.length) return null;
          return (
            <section key={cat}>
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">{cat}</h3>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                {shown.map((t) => (
                  <button key={t.id} onClick={() => openTpl(t.id)} className="group rounded-lg border border-rule bg-paper p-3 text-left transition hover:border-accent hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-accent">
                    <div className="flex items-center gap-2 font-medium text-ink">
                      <span className="size-1.5 rounded-full bg-accent opacity-0 transition group-hover:opacity-100" />
                      {t.title}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-ink-2">{t.description}</p>
                  </button>
                ))}
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-4 text-xs text-muted">{listTemplates().length} templates. Contribute your own: see CONTRIBUTING.md.</p>
    </Modal>
  );
}

/* ── Parametric MLP ──────────────────────────────────────────────────────── */

export function MlpDialog({ open, onOpenChange }: P) {
  const source = useEditor((s) => s.source);
  const selection = useEditor((s) => s.selection);
  const doc = useEditor((s) => s.doc);
  // Re-edit: if the selection is inside an MLP component block, edit that block.
  const existing = useMemo(() => {
    const blocks = parseComponent(source).filter((b) => b.kind === "mlp");
    const it = selection.length ? doc.byId.get(selection[0]) : undefined;
    if (it) {
      const b = blocks.find((b) => it.src.stmt.from >= b.range.from && it.src.stmt.to <= b.range.to);
      if (b) return b;
    }
    return null;
  }, [source, selection, doc]);
  const init = normalizeMlp((existing?.params as Partial<MlpParams>) ?? DEFAULT_MLP);
  const [layers, setLayers] = useState(init.layers.join("-"));
  const [spacing, setSpacing] = useState(String(init.spacing));
  const [gap, setGap] = useState(String(init.nodeGap));
  const [bias, setBias] = useState(init.bias);
  const [labels, setLabels] = useState(init.labels);
  const [color, setColor] = useState(init.color);
  const params = normalizeMlp({ layers: layers.split(/[-,\s]+/).map(Number).filter((n) => n > 0), spacing: Number(spacing), nodeGap: Number(gap), bias, labels, color });
  const apply = () => {
    const s = useEditor.getState();
    const code = generateMlp(params);
    if (existing) {
      s.dispatch([{ from: existing.range.from, to: existing.range.to, insert: code }], { origin: "command" });
      s.notify("MLP updated");
    } else {
      let src = s.source;
      if (!/\\begin\{tikzpicture\}/.test(src)) {
        s.load("\\begin{tikzpicture}[>=Stealth]\n\\end{tikzpicture}\n", { keepHistory: true });
        src = useEditor.getState().source;
      }
      const d = useEditor.getState().doc;
      const pos = d.diagram.picture.bodyEnd;
      const body = code
        .split("\n")
        .map((l) => `  ${l}`)
        .join("\n");
      useEditor.getState().dispatch([{ from: pos, to: pos, insert: `${body}\n` }], { origin: "command" });
      useEditor.getState().notify("Inserted an MLP. Select a neuron and reopen this form to change it.");
      void src;
    }
    close();
    requestAnimationFrame(() => fitView(48, true));
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={existing ? "Edit MLP" : "Insert MLP"} description="A fully connected network generated with \foreach. The parameters are stored in a comment so you can re-open this form later.">
      <div className="space-y-2.5">
        <Field label="Layer sizes">
          <Input value={layers} onChange={(e) => setLayers(e.target.value)} placeholder="3-4-4-2" aria-label="Layer sizes" />
        </Field>
        <Field label="Layer spacing">
          <Input value={spacing} onChange={(e) => setSpacing(e.target.value)} aria-label="Layer spacing (cm)" />
        </Field>
        <Field label="Neuron gap">
          <Input value={gap} onChange={(e) => setGap(e.target.value)} aria-label="Neuron gap (cm)" />
        </Field>
        <Field label="Neuron fill">
          <Input value={color} onChange={(e) => setColor(e.target.value)} aria-label="Neuron fill colour" />
        </Field>
        <label className="flex items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={bias} onChange={(e) => setBias(e.target.checked)} /> Bias nodes
        </label>
        <label className="flex items-center gap-2 text-xs text-ink-2">
          <input type="checkbox" checked={labels} onChange={(e) => setLabels(e.target.checked)} /> Layer captions and input/output labels
        </label>
        <pre className="max-h-40 overflow-auto rounded-md bg-code-bg p-2 font-mono text-[10.5px] text-ink-2">{generateMlp(params)}</pre>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button variant="accent" onClick={apply}>
            {existing ? "Update MLP" : "Insert MLP"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── Import ──────────────────────────────────────────────────────────────── */

export function ImportDialog({ open, onOpenChange }: P) {
  const [text, setText] = useState("");
  const [pick, setPick] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const pictures = useMemo(() => (text.trim() ? parse(text).pictures : []), [text]);
  const doImport = () => {
    if (!text.trim()) return;
    const pics = parse(text).pictures;
    let src = text;
    if (pics.length > 1 || (pics[0]?.form === "env" && /\\documentclass|\\begin\{document\}/.test(text))) {
      const p = pics[Math.min(pick, pics.length - 1)];
      // Keep \tikzset/\tikzstyle/\definecolor/\usetikzlibrary lines from the preamble.
      const pre = text
        .slice(0, pics[0].from)
        .split("\n")
        .filter((l) => /\\(tikzset|tikzstyle|definecolor|colorlet|usetikzlibrary)/.test(l));
      const sets = [...text.slice(0, pics[0].from).matchAll(/\\tikzset\s*\{[\s\S]*?\n\}/g)].map((m) => m[0]);
      src = [...(sets.length ? sets : pre), text.slice(p.from, p.to)].join("\n") + "\n";
    }
    useEditor.getState().load(src, { name: "Imported diagram", id: newId(), keepHistory: true });
    setText("");
    close();
    requestAnimationFrame(() => fitView(48, true));
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Import TikZ" description="Paste a tikzpicture, a snippet, or a whole .tex document, or open a file. Anything Anchor can't edit visually is kept verbatim.">
      <div className="space-y-2">
        <textarea
          aria-label="TikZ to import"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder={"\\begin{tikzpicture}\n  \\node (a) {A};\n\\end{tikzpicture}"}
          className="h-48 w-full resize-y rounded-md border border-rule bg-code-bg p-2 font-mono text-xs text-ink outline-none focus:border-accent"
        />
        {pictures.length > 1 && (
          <Field label="Picture">
            <Select ariaLabel="Which tikzpicture" value={String(pick)} onChange={(v) => setPick(Number(v))} options={pictures.map((p, i) => ({ value: String(i), label: `#${i + 1}: ${text.slice(p.from, p.from + 60).replace(/\s+/g, " ")}…` }))} />
          </Field>
        )}
        <div className="flex items-center justify-between gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".tex,.tikz,.txt"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setText(await f.text());
            }}
          />
          <Button variant="outline" onClick={() => fileRef.current?.click()}>
            Open .tex / .tikz file…
          </Button>
          <Button variant="accent" onClick={doImport} disabled={!text.trim()}>
            Import
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── Projects ────────────────────────────────────────────────────────────── */

export function ProjectsDialog({ open, onOpenChange }: P) {
  const [list, setList] = useState<ProjectMeta[]>([]);
  useEffect(() => {
    if (open) void listProjects().then(setList);
  }, [open]);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Recent diagrams" description="Saved automatically in this browser (IndexedDB). Nothing is uploaded.">
      {list.length === 0 ? (
        <p className="text-sm text-muted">No saved diagrams yet.</p>
      ) : (
        <ul className="divide-y divide-rule rounded-lg border border-rule">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2">
              <button
                className="flex-1 text-left text-sm text-ink hover:text-accent-ink"
                onClick={async () => {
                  const pr = await loadProject(p.id);
                  if (pr) useEditor.getState().load(pr.source, { name: pr.name, id: pr.id });
                  close();
                  requestAnimationFrame(() => fitView(48, true));
                }}
              >
                {p.name}
                <span className="ml-2 text-xs text-muted">{new Date(p.updatedAt).toLocaleString()}</span>
              </button>
              <Button
                size="icon"
                aria-label={`Delete ${p.name}`}
                onClick={async () => {
                  if (!confirm(`Delete "${p.name}" from this browser?`)) return;
                  await deleteProject(p.id);
                  setList(await listProjects());
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/* ── Shortcuts ───────────────────────────────────────────────────────────── */

export function ShortcutsDialog({ open, onOpenChange }: P) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Keyboard shortcuts">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="font-mono text-xs text-ink">{k}</dt>
            <dd className="text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}

/* ── Settings (BYO key) ──────────────────────────────────────────────────── */

export function SettingsDialog({ open, onOpenChange }: P) {
  const [s, setS] = useState<AiSettings>({ provider: "anthropic" });
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (open) void loadAiSettings().then(setS);
  }, [open]);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Settings" description="AI features are optional and use your own API key.">
      <div className="space-y-3">
        <div className="rounded-lg border border-rule bg-paper-2 p-3 text-xs text-ink-2">
          <KeyRound className="mb-1 size-4 text-accent-ink" />
          Your key is stored <b>only in this browser</b> (IndexedDB) and sent <b>directly</b> from your browser to the provider you choose. Anchor has no server and never sees it. It is never put in share links or logs. You pay the provider for what you use.
        </div>
        <Field label="Provider">
          <Select ariaLabel="AI provider" value={s.provider} onChange={(v) => setS({ ...s, provider: v as AiSettings["provider"] })} options={[{ value: "anthropic", label: "Anthropic (Claude)" }, { value: "openai", label: "OpenAI" }]} />
        </Field>
        {s.provider === "anthropic" ? (
          <>
            <Field label="API key">
              <Input type="password" autoComplete="off" value={s.anthropicKey ?? ""} onChange={(e) => setS({ ...s, anthropicKey: e.target.value.trim() })} placeholder="sk-ant-…" aria-label="Anthropic API key" />
            </Field>
            <Field label="Model">
              <Input value={s.anthropicModel ?? ""} onChange={(e) => setS({ ...s, anthropicModel: e.target.value.trim() })} placeholder={DEFAULT_MODELS.anthropic} aria-label="Anthropic model" />
            </Field>
          </>
        ) : (
          <>
            <Field label="API key">
              <Input type="password" autoComplete="off" value={s.openaiKey ?? ""} onChange={(e) => setS({ ...s, openaiKey: e.target.value.trim() })} placeholder="sk-…" aria-label="OpenAI API key" />
            </Field>
            <Field label="Model">
              <Input value={s.openaiModel ?? ""} onChange={(e) => setS({ ...s, openaiModel: e.target.value.trim() })} placeholder={DEFAULT_MODELS.openai} aria-label="OpenAI model" />
            </Field>
          </>
        )}
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            onClick={async () => {
              await clearAiSettings();
              setS({ provider: "anthropic" });
              useEditor.getState().notify("Keys removed from this browser");
            }}
          >
            Remove keys
          </Button>
          <Button
            variant="accent"
            onClick={async () => {
              await saveAiSettings(s);
              setSaved(true);
              useEditor.getState().notify("Saved in this browser");
            }}
          >
            {saved ? "Saved ✓" : "Save"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ── AI ──────────────────────────────────────────────────────────────────── */

async function fileToImage(f: File): Promise<{ img: AiImage; url: string }> {
  // Downscale large photos so requests stay small (max 1600px).
  const url = URL.createObjectURL(f);
  const bmp = await createImageBitmap(f);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const data = c.toDataURL("image/png").split(",")[1];
  return { img: { mediaType: "image/png", data }, url };
}

export function AiDialog({ open, onOpenChange }: P) {
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [mode, setMode] = useState<"text" | "sketch" | "explain">("text");
  const [text, setText] = useState("");
  const [image, setImage] = useState<{ img: AiImage; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<string | null>(null);
  const [fix, setFix] = useState<{ from: number; to: number; code: string } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const doc = useEditor((s) => s.doc);
  const opaque = doc.diagram.items.filter((i) => i.type === "opaque");
  const firstError = doc.diagram.diagnostics.find((d) => d.severity === "error");
  useEffect(() => {
    if (open) void loadAiSettings().then(setSettings);
  }, [open]);
  const ready = settings && hasKey(settings);

  const run = async () => {
    if (!settings) return;
    const provider = await getProvider(settings);
    if (!provider) return;
    setBusy(true);
    setOut(null);
    abort.current = new AbortController();
    try {
      if (mode === "explain") {
        const target = opaque[0];
        const code = target ? target.sourceText : doc.source;
        const explanation = await explainCode(provider, code, abort.current.signal);
        setOut(explanation);
        if (target || firstError) {
          const range = target ? target.src.stmt : { from: firstError!.from, to: Math.max(firstError!.to, doc.source.indexOf(";", firstError!.from) + 1) };
          const fixed = await suggestFix(provider, doc.source.slice(range.from, range.to), target ? `Not supported by the visual editor: ${target.reason}` : firstError!.message, abort.current.signal);
          setFix({ ...range, code: fixed });
        }
      } else {
        const prompt = mode === "sketch" ? sketchPrompt(text) : textPrompt(text);
        const r = await generateDiagram(provider, prompt, mode === "sketch" && image ? [image.img] : [], katexMeasurer, abort.current.signal);
        const s = useEditor.getState();
        s.load(r.source, { name: mode === "sketch" ? "Sketch → TikZ" : text.slice(0, 40) || "AI diagram", id: newId(), keepHistory: true });
        // The uploaded picture is only sent to the model; release it once the code is back.
        if (image) {
          URL.revokeObjectURL(image.url);
          setImage(null);
        }
        s.notify(r.warning ?? `Generated with ${provider.label}${r.attempts > 1 ? " (after one retry)" : ""}. Drag to fix anything.`, r.warning ? "error" : "info");
        close();
        requestAnimationFrame(() => fitView(48, true));
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setOut(`⚠ ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={(o) => (!o && abort.current?.abort(), onOpenChange(o))} title="AI assist" description="Bring your own key. Output goes through Anchor's parser and Make it clean before it reaches the canvas." wide>
      {!settings ? null : !ready ? (
        <div className="space-y-3 text-sm text-ink-2">
          <p>AI features use your own Anthropic or OpenAI API key, stored only in this browser and sent straight to the provider. Anchor never sees it, and without a key nothing is sent anywhere.</p>
          <Button
            variant="accent"
            onClick={() => {
              close();
              useEditor.getState().set({ dialog: "settings" });
            }}
          >
            <KeyRound className="size-4" /> Add an API key
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex gap-1">
            {(
              [
                ["text", "Text → diagram"],
                ["sketch", "Sketch / image → TikZ"],
                ["explain", "Explain / fix code"],
              ] as const
            ).map(([m, l]) => (
              <Button key={m} size="sm" variant="outline" className={mode === m ? "border-accent text-ink" : ""} onClick={() => setMode(m)}>
                {l}
              </Button>
            ))}
          </div>
          {mode !== "explain" && (
            <textarea
              aria-label="Describe the diagram"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder={mode === "text" ? "a 3-layer MLP with 4 hidden units and ReLU labels" : "Optional notes, e.g. 'the boxes are encoder layers'"}
              className="h-24 w-full resize-y rounded-md border border-rule bg-paper p-2 text-sm text-ink outline-none focus:border-accent"
            />
          )}
          {mode === "sketch" && (
            <label
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-rule p-4 text-xs text-muted hover:border-accent"
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f?.type.startsWith("image/")) setImage(await fileToImage(f));
              }}
            >
              {image ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={image.url} alt="Uploaded sketch" className="max-h-48 rounded" />
              ) : (
                <>
                  <ImageUp className="size-6" /> Drop a photo of a whiteboard sketch or a figure screenshot, or click to choose
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setImage(await fileToImage(f));
                }}
              />
            </label>
          )}
          {mode === "explain" && (
            <p className="text-xs text-ink-2">
              {opaque.length
                ? `Explains the first block kept as raw code (${opaque[0].reason}) and suggests a fix you can accept or reject.`
                : firstError
                  ? `Explains the diagram and suggests a fix for: ${firstError.message}`
                  : "Explains the current diagram's code."}
            </p>
          )}
          {out && <div className="whitespace-pre-wrap rounded-md border border-rule bg-paper-2 p-3 text-sm text-ink">{out}</div>}
          {fix && (
            <div className="space-y-2">
              <div className="grid gap-2 md:grid-cols-2">
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Current</div>
                  <pre className="max-h-48 overflow-auto rounded bg-code-bg p-2 font-mono text-[11px] text-ink-2 line-through decoration-accent/40">{doc.source.slice(fix.from, fix.to)}</pre>
                </div>
                <div>
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted">Suggested</div>
                  <pre className="max-h-48 overflow-auto rounded bg-code-bg p-2 font-mono text-[11px] text-ink">{fix.code}</pre>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setFix(null)}>
                  Reject
                </Button>
                <Button
                  variant="accent"
                  onClick={() => {
                    const s = useEditor.getState();
                    s.dispatch([{ from: fix.from, to: fix.to, insert: fix.code }], { origin: "command" });
                    s.notify("Fix applied (undo to revert)");
                    setFix(null);
                    close();
                  }}
                >
                  Accept fix
                </Button>
              </div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted">Using {settings.provider === "anthropic" ? settings.anthropicModel || DEFAULT_MODELS.anthropic : settings.openaiModel || DEFAULT_MODELS.openai}</span>
            <div className="flex gap-2">
              {busy && (
                <Button variant="outline" onClick={() => abort.current?.abort()}>
                  Cancel
                </Button>
              )}
              <Button variant="accent" onClick={run} disabled={busy || (mode === "text" && !text.trim()) || (mode === "sketch" && !image)}>
                {busy && <Loader2 className="size-4 animate-spin" />}
                {mode === "explain" ? "Explain" : "Generate"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

// Exposed for tests: apply a suggested fix through the pipeline the editor uses.
export function previewFix(source: string, from: number, to: number, code: string): string {
  return applyEdits(source, [{ from, to, insert: code }]);
}
export { buildDoc };

