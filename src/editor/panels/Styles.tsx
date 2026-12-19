"use client";
/** Styles panel: the picture's \tikzset styles. Editing one updates every user. */
import { useState } from "react";
import { Plus, Sparkles } from "lucide-react";
import type { IRStyle } from "@/core/ir";
import { addStyle, applyStyle, extractStyle, setStyleText } from "@/core/ops/edit";
import { styleUsage } from "@/core/ops/inherited";
import { Button, Input } from "@/components/ui";
import { useEditor } from "../store";

export function Styles() {
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const styles = doc.diagram.styles;
  const usage = (name: string) => styleUsage(doc, name);
  const [newName, setNewName] = useState("");
  const [newOpts, setNewOpts] = useState("draw, rounded corners, fill=blue!10");
  const st = useEditor.getState;
  const selNode = selection.map((id) => doc.byId.get(id)).find((i) => i?.type === "node");

  return (
    <div className="space-y-3 p-3">
      <p className="text-xs text-ink-2">
        Shared <code className="font-mono">\tikzset</code> styles. Change one and every object using it updates, on the canvas and in the code.
      </p>
      {styles.length === 0 && <p className="rounded-md border border-dashed border-rule p-3 text-xs text-muted">No styles yet. Create one below, or select a node and extract its look into a style.</p>}
      <ul className="space-y-2">
        {styles.map((s) => (
          <StyleRow key={s.name} s={s} uses={usage(s.name)} canApply={!!selection.length} />
        ))}
      </ul>
      {selNode && (
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => {
            const name = prompt("Style name for this node's look:", "block");
            if (name) st().run(extractStyle(st().doc, selNode.id, name.trim()), { ok: `Created style '${name}' and applied it to matching nodes` });
          }}
        >
          <Sparkles className="size-3.5" /> Extract style from selected node
        </Button>
      )}
      <div className="space-y-1.5 rounded-lg border border-rule p-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">New style</div>
        <Input placeholder="name, e.g. neuron" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label="New style name" />
        <Input value={newOpts} onChange={(e) => setNewOpts(e.target.value)} onKeyDown={(e) => e.stopPropagation()} aria-label="New style options" />
        <Button
          size="sm"
          variant="solid"
          disabled={!/^[A-Za-z][\w -]*$/.test(newName.trim())}
          onClick={() => {
            st().run(addStyle(st().doc, newName.trim(), newOpts), { ok: `Added style '${newName}'` });
            setNewName("");
          }}
        >
          <Plus className="size-3.5" /> Add style
        </Button>
      </div>
    </div>
  );
}

function StyleRow({ s, uses: usage, canApply }: { s: IRStyle; uses: { total: number; via: string[] }; canApply: boolean }) {
  const uses = usage.total;
  const text = s.options.map((o) => (o.value === undefined ? o.key : `${o.key}=${o.value}`)).join(", ");
  const [v, setV] = useState(text);
  const [prev, setPrev] = useState(text);
  if (text !== prev) {
    setPrev(text);
    setV(text);
  }
  const st = useEditor.getState;
  const editable = !!s.src.inner && !s.hasArgs;
  return (
    <li className="rounded-lg border border-rule bg-paper p-2">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-medium text-ink">{s.name}</span>
        <span className="text-[10px] text-muted" title={usage.via.length ? `Counts objects using ${usage.via.join(", ")}, which include ${s.name}` : undefined}>
          {uses} use{uses === 1 ? "" : "s"}
          {usage.via.length > 0 && ` (via ${usage.via.join(", ")})`}
        </span>
      </div>
      <textarea
        aria-label={`Options of style ${s.name}`}
        className="block min-h-12 w-full resize-y rounded-md border border-rule bg-code-bg px-2 py-1 font-mono text-[11px] text-ink outline-none focus:border-accent disabled:opacity-60"
        value={v}
        disabled={!editable}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          }
          if (e.key === "Escape") setV(text);
        }}
        onBlur={() => v !== text && st().run(setStyleText(st().doc, s.name, v))}
      />
      {editable && v !== text && <p className="mt-0.5 text-[10px] text-muted">Enter to apply · Shift+Enter for a new line · Esc to undo</p>}
      {canApply && (
        <Button
          size="sm"
          className="mt-1"
          onClick={() => {
            const d = st().doc;
            const edits = st().selection.flatMap((id) => applyStyle(d, id, s.name));
            st().run(edits, { ok: `Applied '${s.name}'` });
          }}
        >
          Apply to selection
        </Button>
      )}
    </li>
  );
}
