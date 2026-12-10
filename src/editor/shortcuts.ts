/** Global keyboard shortcuts (ignored while typing in inputs or CodeMirror). */
import { useEffect } from "react";
import type { Id, IRNode } from "@/core/ir";
import { copyText, deleteItems, group, pasteText, zOrder } from "@/core/ops/edit";
import { moveNodes } from "@/core/ops/move";
import { useEditor, type Tool } from "./store";
import { fitView, zoomBy } from "./viewport";
import { stepFontSize } from "./font";

const CM = 28.45274;

const TOOL_KEYS: Record<string, Tool> = { v: "select", n: "node", r: "rect", c: "circle", e: "edge", l: "line", b: "bezier", h: "pan" };

export const SHORTCUTS: [string, string][] = [
  ["V / N / R / C / E / L / B / H", "Select, text node, rectangle, circle, edge, line, Bézier, pan"],
  ["Space + drag", "Pan"],
  ["Ctrl + wheel", "Zoom"],
  ["Ctrl 0", "Zoom to fit"],
  ["Arrows (Shift ×10)", "Nudge 0.1 cm (1 cm)"],
  ["Alt + drag", "Move without snapping"],
  ["Enter / double-click", "Edit label"],
  ["Tab / Shift Tab", "Select next / previous object"],
  ["Delete", "Delete selection"],
  ["Ctrl Z / Ctrl Shift Z", "Undo / redo (canvas and code share one history)"],
  ["Ctrl C / X / V / D", "Copy, cut, paste (TikZ text), duplicate"],
  ["Ctrl A", "Select all"],
  ["Ctrl G", "Group as scope"],
  ["] / [", "Bring to front / send to back"],
  ["Ctrl ] / Ctrl [", "Larger / smaller text"],
  ["Drag a link dot", "Select a node, then drag one of its side dots onto another object or line end to link them"],
  ["Right-click", "Object menu: text size, Detach a relationship, Attach to another object, delete"],
  ["?", "Show shortcuts"],
];

function typing(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable || !!t.closest(".cm-editor"));
}

let nudgeSeq = 0;

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const s = useEditor.getState();
      if (s.dialog) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && (e.key === "]" || e.key === "[")) {
        e.preventDefault();
        const nodes = s.selection.map((id) => s.doc.byId.get(id)).filter((n): n is IRNode => n?.type === "node" && !n.isCoordinate && !n.readonly);
        if (nodes.length) s.dispatch(nodes.flatMap((n) => stepFontSize(s.doc, n, e.key === "]" ? 1 : -1)), { origin: "canvas" });
        return;
      }
      if (mod && k === "y") {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && k === "a") {
        e.preventDefault();
        s.select(s.doc.diagram.items.filter((i) => i.type !== "opaque").map((i) => i.id));
        return;
      }
      if (mod && (k === "c" || k === "x")) {
        if (!s.selection.length) return;
        e.preventDefault();
        const text = copyText(s.doc, s.selection);
        void navigator.clipboard?.writeText(text).catch(() => {});
        if (k === "x") s.run(deleteItems(s.doc, s.selection), { select: [] });
        else s.notify("Copied as TikZ");
        return;
      }
      if (mod && k === "d") {
        e.preventDefault();
        const text = copyText(s.doc, s.selection);
        if (text) s.run(pasteText(s.doc, text), { ok: "Duplicated" });
        return;
      }
      if (mod && k === "g") {
        e.preventDefault();
        s.run(group(s.doc, s.selection), { ok: "Grouped as a scope" });
        return;
      }
      if (mod && (k === "0")) {
        e.preventDefault();
        fitView();
        return;
      }
      if (mod && (k === "=" || k === "+")) {
        e.preventDefault();
        zoomBy(1.2);
        return;
      }
      if (mod && k === "-") {
        e.preventDefault();
        zoomBy(1 / 1.2);
        return;
      }
      if (mod) return;
      if (k in TOOL_KEYS && !e.altKey) {
        s.setTool(TOOL_KEYS[k]);
        return;
      }
      if (e.key === "?") {
        s.set({ dialog: "shortcuts" });
        return;
      }
      if (e.key === "Escape") {
        s.set({ selection: [], tool: "select", editingLabel: null, hint: null });
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        if (!s.selection.length) return;
        e.preventDefault();
        s.run(deleteItems(s.doc, s.selection), { select: [] });
        return;
      }
      if (e.key === "Enter") {
        const it = s.selection.length === 1 ? s.doc.byId.get(s.selection[0]) : undefined;
        if (it?.type === "node" && !it.isCoordinate) {
          e.preventDefault();
          s.set({ editingLabel: it.id });
        }
        return;
      }
      if (e.key === "]" || e.key === "[") {
        s.run(zOrder(s.doc, s.selection, e.key === "]" ? "front" : "back"));
        return;
      }
      if (e.key === "Tab") {
        const ids: Id[] = s.doc.diagram.items.filter((i) => i.type !== "opaque").map((i) => i.id);
        if (!ids.length) return;
        e.preventDefault();
        const cur = s.selection.length ? ids.indexOf(s.selection[s.selection.length - 1]) : -1;
        const next = (cur + (e.shiftKey ? -1 : 1) + ids.length) % ids.length;
        s.select([ids[next]]);
        return;
      }
      if (e.key.startsWith("Arrow")) {
        const nodes = s.selection.filter((id) => s.doc.scene.nodes.has(id));
        if (!nodes.length) return;
        e.preventDefault();
        const step = (e.shiftKey ? 1 : 0.1) * CM;
        const d = { x: e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0, y: e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0 };
        const moves = nodes.map((id) => {
          const c = s.doc.scene.nodes.get(id)!.center;
          return { id, center: { x: c.x + d.x, y: c.y + d.y } };
        });
        const tx = s.tx?.tag.startsWith("nudge") && Date.now() - s.tx.time < 800 ? s.tx.tag : `nudge${++nudgeSeq}`;
        s.dispatch(moveNodes(s.doc, moves, { snap: false }), { origin: "canvas", tx });
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing(e)) return;
      const text = e.clipboardData?.getData("text/plain");
      if (!text || !/\\(node|draw|path|coordinate|begin|fill|filldraw|foreach|tikzset)/.test(text)) return;
      e.preventDefault();
      const s = useEditor.getState();
      s.run(pasteText(s.doc, text), { ok: "Pasted TikZ" });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("paste", onPaste);
    };
  }, []);
}
