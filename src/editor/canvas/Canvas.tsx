"use client";
/**
 * The canvas: renders the Scene and turns gestures into core ops.
 * It never edits text itself — every change goes through an op → TextEdit[] →
 * store.dispatch. Drags recompute edits from the drag-start source each frame
 * (no accumulated rounding) and form a single undo step.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { AnchorRef, Id, IRPath, PointExpr } from "@/core/ir";
import { anchorPoint, cmdsToSvg } from "@/core/layout/geometry";
import { applyTransform, lengthPt } from "@/core/layout/layout";
import type { Pt, SceneNode } from "@/core/layout/scene";
import { addEdge, addEdgeLabel, addNode, addPath, deleteItems, setNodeSize, setNodeText, setOption, type PathPoint } from "@/core/ops/edit";
import { stepFontSize } from "../font";
import { detachRelations, moveNodeLabel, reattachWires, relationsOf, translatePath, type DetachedEnd, type Relation } from "@/core/ops/connect";
import { attachNode, attachPathEnd, connectTouching, displayName, linkCoordToAnchor, linkCoordToTarget, linkTargets, pathEndPoint, placeRelativeTo, touchingCount, type LinkTarget } from "@/core/ops/link";
import { moveCoord, moveLabel, moveNodes, reconnectEdge, suggestReanchor, suggestRelative, transformFor } from "@/core/ops/move";
import type { ParsedDoc } from "@/core/document";
import type { CoordSyntax } from "@/core/tikz/syntax";
import { fmt } from "@/core/tikz/units";
import { cn } from "@/lib/cn";
import { useEditor, type EditorState } from "../store";
import { flip, NodeView, PathView } from "./render";
import { CM, nearAnchors, snapCenter, type AnchorHit, type Guide } from "./snap";
import { viewport } from "../viewport";
import { absoluteText, callName, relationView } from "./relation";
import { edgesThrough } from "@/core/ops/overlap";

type Drag =
  | { kind: "pan"; sx: number; sy: number; panX: number; panY: number }
  | { kind: "move"; base: string; baseDoc: ParsedDoc; ids: Id[]; start: Pt; starts: Map<Id, Pt>; primary: Id; tx: string; moved: boolean }
  | { kind: "box"; start: Pt; cur: Pt; additive: boolean }
  | { kind: "create"; tool: EditorState["tool"]; start: Pt; cur: Pt; startRef: AnchorHit | null; endRef: AnchorHit | null }
  | { kind: "endpoint"; edgeId: Id; end: "from" | "to"; cur: Pt; target: AnchorHit | null; over: SceneNode | null }
  | { kind: "vertex"; base: string; baseDoc: ParsedDoc; pathId: Id; co: CoordSyntax; pe: PointExpr; scope?: Id; relBase?: Pt; tx: string }
  | { kind: "pathmove"; base: string; baseDoc: ParsedDoc; id: Id; start: Pt; tx: string; moved: boolean }
  | { kind: "nodelabel"; base: string; baseDoc: ParsedDoc; owner: Id; k: number; start: Pt; startCenter: Pt; tx: string; moved: boolean }
  | { kind: "label"; base: string; baseDoc: ParsedDoc; id: Id; start: Pt; startCenter: Pt; tx: string; moved: boolean }
  | { kind: "resize"; base: string; baseDoc: ParsedDoc; id: Id; center: Pt; circle: boolean; rotate: number; tx: string }
  | { kind: "rotate"; base: string; baseDoc: ParsedDoc; id: Id; center: Pt; tx: string; angle: number }
  /** Dragging from a node's link dot onto another object. */
  | { kind: "link"; id: Id; from: Pt; cur: Pt; targets: LinkTarget[]; target: LinkTarget | null };

interface Handle {
  at: Pt;
  co: CoordSyntax;
  pe: PointExpr;
  scope?: Id;
  control: boolean;
  /** For relative coordinates: the point the offset is measured from. */
  base?: Pt;
}

function nodeName(doc: ParsedDoc, id: Id): string {
  const it = doc.byId.get(id);
  return it && it.type === "node" ? displayName(doc, id) : id.replace(/@.*/, "");
}

/**
 * Draggable vertices of a free path: absolute xy/polar coordinates, and
 * relative `+(…)`/`++(…)` ones whose base point is known (e.g. a force
 * vector `(m.north) -- ++(0,1.2)` gets a handle at its tip).
 */
function pathHandles(doc: ParsedDoc, p: IRPath): Handle[] {
  if (p.readonly) return [];
  const t = transformFor(doc, p.scope);
  const o = applyTransform(t, { x: 0, y: 0 });
  const out: Handle[] = [];
  const local = (pe: PointExpr): Pt | null => {
    if (pe.kind === "xy") return { x: lengthPt(pe.x, t.xUnit), y: lengthPt(pe.y, t.yUnit) };
    if (pe.kind === "polar") {
      const r = lengthPt(pe.radius, t.xUnit);
      return { x: Math.cos((pe.angle * Math.PI) / 180) * r, y: Math.sin((pe.angle * Math.PI) / 180) * r };
    }
    return null;
  };
  // Current point while walking the path (null when unknown).
  let cur: Pt | null = null;
  const resolve = (pe: PointExpr): Pt | null => {
    if (pe.kind === "rel") {
      const d = local(pe.delta);
      if (!cur || !d) return null;
      const w = applyTransform(t, d);
      return { x: cur.x + w.x - o.x, y: cur.y + w.y - o.y };
    }
    if (pe.kind === "node") {
      const n = doc.scene.nodes.get(pe.ref.node);
      return n ? anchorPoint(n, pe.ref.anchor ?? "center") : null;
    }
    const l = local(pe);
    return l ? applyTransform(t, l) : null;
  };
  const push = (pe: PointExpr | undefined, control = false) => {
    if (!pe) return;
    const at = resolve(pe);
    const base = cur;
    if (pe.kind !== "rel" || pe.rel === "++") cur = control ? cur : at;
    if (!at || !pe.src) return;
    if (pe.kind === "xy" || pe.kind === "polar") out.push({ at, co: pe.src, pe, scope: p.scope, control });
    else if (pe.kind === "rel" && !control && base && (pe.delta.kind === "xy" || pe.delta.kind === "polar")) out.push({ at, co: pe.src, pe, scope: p.scope, control, base });
  };
  for (const s of p.segments) {
    if (s.kind === "curve") {
      // Relative control points follow special TikZ rules; only absolute ones get handles.
      if (s.c1.kind !== "rel") push(s.c1, true);
      if (s.c2.kind !== "rel") push(s.c2, true);
    }
    if ("to" in s) push(s.to as PointExpr);
    else if (s.kind === "arc") cur = null;
  }
  return out;
}

/** Wire ends detached from each node this session (by node name), for "Reattach wires". */
const DETACHED = new Map<string, DetachedEnd[]>();

export function Canvas() {
  const svgRef = useRef<SVGSVGElement>(null);
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const view = useEditor((s) => s.view);
  const tool = useEditor((s) => s.tool);
  const hint = useEditor((s) => s.hint);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [guides, setGuides] = useState<Guide[]>([]);
  const [anchors, setAnchors] = useState<{ shown: AnchorHit[]; snap: AnchorHit | null }>({ shown: [], snap: null });
  const [spaceDown, setSpaceDown] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const txCounter = useRef(0);
  const [menu, setMenu] = useState<{ x: number; y: number; id: Id; flip: boolean } | null>(null);



  const setDragBoth = (d: Drag | null) => {
    dragRef.current = d;
    setDrag(d);
  };

  /* ── geometry helpers ─────────────────────────────────────────────── */
  const toWorld = useCallback((clientX: number, clientY: number): Pt => {
    const r = svgRef.current!.getBoundingClientRect();
    const { zoom, panX, panY } = useEditor.getState().view;
    return { x: (clientX - r.left - panX) / zoom, y: -(clientY - r.top - panY) / zoom };
  }, []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      viewport.w = e.contentRect.width;
      viewport.h = e.contentRect.height;
      setSize({ w: e.contentRect.width, h: e.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Wheel: pan; Ctrl/⌘ + wheel (or pinch): zoom around the pointer.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom, panX, panY } = useEditor.getState().view;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const nz = Math.min(12, Math.max(0.2, zoom * Math.exp(-e.deltaY * 0.0025)));
        useEditor.getState().setView({ zoom: nz, panX: mx - ((mx - panX) * nz) / zoom, panY: my - ((my - panY) * nz) / zoom });
      } else useEditor.getState().setView({ panX: panX - e.deltaX, panY: panY - e.deltaY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTyping(e)) setSpaceDown(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setSpaceDown(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const names = useCallback((id: Id) => nodeName(useEditor.getState().doc, id), []);

  /* ── pointer handlers ─────────────────────────────────────────────── */
  const startVertex = (path: IRPath, h: Handle) => {
    const st = useEditor.getState();
    setDragBoth({ kind: "vertex", base: st.source, baseDoc: st.doc, pathId: path.id, co: h.co, pe: h.pe, scope: h.scope, relBase: h.base, tx: `vertex${++txCounter.current}` });
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (menu) setMenu(null);
    if (e.button === 2) return;
    svgRef.current?.setPointerCapture(e.pointerId);
    const st = useEditor.getState();
    const p = toWorld(e.clientX, e.clientY);
    const target = (e.target as Element).closest("[data-id]") as SVGElement | null;
    const hitId = target?.dataset.id;
    const handle = (e.target as Element).closest("[data-handle]") as SVGElement | null;
    st.set({ hint: null });

    if (e.button === 1 || tool === "pan" || spaceDown) {
      setDragBoth({ kind: "pan", sx: e.clientX, sy: e.clientY, panX: st.view.panX, panY: st.view.panY });
      return;
    }

    if (handle) {
      const kind = handle.dataset.handle!;
      if (kind === "from" || kind === "to") {
        setDragBoth({ kind: "endpoint", edgeId: handle.dataset.owner!, end: kind, cur: p, target: null, over: null });
        return;
      }
      if (kind === "resize") {
        const sn = st.doc.scene.nodes.get(handle.dataset.owner!);
        if (sn) setDragBoth({ kind: "resize", base: st.source, baseDoc: st.doc, id: sn.id, center: sn.center, circle: sn.shape === "circle", rotate: sn.rotate || 0, tx: `resize${++txCounter.current}` });
        return;
      }
      if (kind === "link") {
        const id = handle.dataset.owner!;
        const from = { x: Number(handle.dataset.x), y: Number(handle.dataset.y) };
        setDragBoth({ kind: "link", id, from, cur: p, targets: linkTargets(st.doc, id), target: null });
        return;
      }
      if (kind === "rotate") {
        const sn = st.doc.scene.nodes.get(handle.dataset.owner!);
        if (sn) setDragBoth({ kind: "rotate", base: st.source, baseDoc: st.doc, id: sn.id, center: sn.center, tx: `rotate${++txCounter.current}`, angle: sn.rotate || 0 });
        return;
      }
      if (kind === "vertex") {
        const path = st.doc.byId.get(handle.dataset.owner!) as IRPath;
        const h = pathHandles(st.doc, path)[Number(handle.dataset.index)];
        if (h) startVertex(path, h);
        return;
      }
    }

    if (tool === "select") {
      // A label on a path (e.g. a force vector's label) moves on its own:
      // dragging rewrites its `above=3mm`-style placement, not the path.
      const labelEl = (e.target as Element).closest("[data-node-label]") as SVGElement | null;
      if (labelEl && hitId && !e.shiftKey) {
        const lid = labelEl.dataset.nodeLabel!;
        const lsn = st.doc.scene.nodes.get(lid);
        const k = Number(lid.split("#label")[1]);
        if (lsn && Number.isFinite(k)) {
          st.select([hitId]);
          setDragBoth({ kind: "nodelabel", base: st.source, baseDoc: st.doc, owner: hitId, k, start: p, startCenter: lsn.center, tx: `nlabel${++txCounter.current}`, moved: false });
          return;
        }
      }
      const hitItem = hitId ? st.doc.byId.get(hitId) : undefined;
      if (hitItem?.type === "node" && hitItem.placement.kind === "onPath" && !e.shiftKey && st.doc.scene.nodes.has(hitItem.id)) {
        st.select([hitItem.id]);
        setDragBoth({ kind: "label", base: st.source, baseDoc: st.doc, id: hitItem.id, start: p, startCenter: st.doc.scene.nodes.get(hitItem.id)!.center, tx: `label${++txCounter.current}`, moved: false });
        return;
      }
      if (hitItem && (hitItem.type === "path" || hitItem.type === "edge") && !e.shiftKey && translatePath(st.doc, hitItem.id, { x: 1, y: 0 }).length) {
        st.select([hitItem.id]);
        setDragBoth({ kind: "pathmove", base: st.source, baseDoc: st.doc, id: hitItem.id, start: p, tx: `pmove${++txCounter.current}`, moved: false });
        return;
      }
      if (hitId) {
        const item = st.doc.byId.get(hitId);
        const already = st.selection.includes(hitId);
        if (e.shiftKey || e.metaKey || e.ctrlKey) st.select([hitId], "toggle");
        else if (!already) st.select([hitId]);
        const sel = e.shiftKey || already ? useEditor.getState().selection : [hitId];
        const movable = sel.filter((id) => {
          const it = st.doc.byId.get(id);
          return it?.type === "node" && st.doc.scene.nodes.has(id);
        });
        if (item?.type === "node" && movable.length) {
          const starts = new Map(movable.map((id) => [id, st.doc.scene.nodes.get(id)!.center]));
          setDragBoth({ kind: "move", base: st.source, baseDoc: st.doc, ids: movable, start: p, starts, primary: hitId, tx: `move${++txCounter.current}`, moved: false });
        }
      } else {
        if (!e.shiftKey) st.select([]);
        setDragBoth({ kind: "box", start: p, cur: p, additive: e.shiftKey });
      }
      return;
    }

    // Creation tools.
    const near = nearAnchors(st.doc.scene, p, st.view.zoom, names);
    let startRef = near.snap;
    if (!startRef && near.overNode && (tool === "edge" || tool === "line")) startRef = { ref: { node: near.overNode.id }, at: near.overNode.center, label: names(near.overNode.id) };
    setDragBoth({ kind: "create", tool, start: startRef && tool !== "rect" && tool !== "circle" && tool !== "node" ? startRef.at : p, cur: p, startRef: tool === "edge" || tool === "line" || tool === "bezier" ? startRef : null, endRef: null });
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const st = useEditor.getState();
    const p = toWorld(e.clientX, e.clientY);
    st.set({ cursor: p });
    const d = dragRef.current;
    if (!d) {
      if (tool === "edge" || tool === "line" || tool === "bezier") setAnchors(nearAnchors(st.doc.scene, p, st.view.zoom, names));
      else if (anchors.shown.length) setAnchors({ shown: [], snap: null });
      return;
    }
    const snapping = st.snap && !e.altKey;
    switch (d.kind) {
      case "pan":
        st.setView({ panX: d.panX + e.clientX - d.sx, panY: d.panY + e.clientY - d.sy });
        break;
      case "box":
        setDragBoth({ ...d, cur: p });
        break;
      case "link":
        setDragBoth({ ...d, cur: p, target: linkTargetAt(st.doc, d.targets, p, st.view.zoom) });
        break;
      case "move": {
        const delta = { x: p.x - d.start.x, y: p.y - d.start.y };
        if (!d.moved && Math.hypot(delta.x, delta.y) * st.view.zoom < 3) return;
        const psn = d.baseDoc.scene.nodes.get(d.primary)!;
        const pStart = d.starts.get(d.primary) ?? psn.center;
        let target = { x: pStart.x + delta.x, y: pStart.y + delta.y };
        const prim = d.baseDoc.byId.get(d.primary);
        if (prim?.type === "node" && prim.readonly && d.ids.length === 1) {
          // Say why instead of silently ignoring the drag (once per gesture).
          if (!d.moved) st.notify(`Can't drag this: ${prim.readonly}.`);
          dragRef.current = { ...d, moved: true };
          return;
        }
        const isAbsolute = prim?.type === "node" && prim.placement.kind === "at";
        if (snapping) {
          const r = snapCenter(d.baseDoc.scene, new Set(d.ids), psn, target, st.view.zoom, isAbsolute ? 0.25 * CM : null);
          target = r.c;
          setGuides(r.guides);
        } else setGuides([]);
        const dd = { x: target.x - pStart.x, y: target.y - pStart.y };
        const moves = d.ids.map((id) => {
          const s0 = d.starts.get(id)!;
          return { id, center: { x: s0.x + dd.x, y: s0.y + dd.y } };
        });
        const edits = moveNodes(d.baseDoc, moves, { snap: snapping });
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        dragRef.current = { ...d, moved: true };
        break;
      }
      case "create": {
        const near = nearAnchors(st.doc.scene, p, st.view.zoom, names, undefined);
        setAnchors(d.tool === "edge" || d.tool === "line" || d.tool === "bezier" ? near : { shown: [], snap: null });
        let endRef = near.snap;
        if (!endRef && near.overNode && d.tool === "edge") endRef = { ref: { node: near.overNode.id }, at: near.overNode.center, label: names(near.overNode.id) };
        let cur = endRef && d.tool !== "edge" ? endRef.at : p;
        if (!endRef && snapping && d.tool !== "edge") cur = { x: Math.round(p.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(p.y / (0.25 * CM)) * 0.25 * CM };
        setDragBoth({ ...d, cur, endRef });
        break;
      }
      case "endpoint": {
        const near = nearAnchors(st.doc.scene, p, st.view.zoom, names);
        setAnchors(near);
        setDragBoth({ ...d, cur: near.snap?.at ?? p, target: near.snap, over: near.overNode });
        break;
      }
      case "resize": {
        // Symmetric about the centre, so the node's placement is untouched.
        const step = snapping ? 0.1 * CM : 0.01 * CM;
        const q = (v: number) => fmt(Math.max(step, Math.round((2 * Math.abs(v)) / step) * step) / CM) + "cm";
        // Measure in the node's own frame, so a rotated node resizes along its own axes.
        const a = (-d.rotate * Math.PI) / 180;
        const vx = p.x - d.center.x;
        const vy = p.y - d.center.y;
        const dx = vx * Math.cos(a) - vy * Math.sin(a);
        const dy = vx * Math.sin(a) + vy * Math.cos(a);
        const edits = d.circle ? setNodeSize(d.baseDoc, d.id, { size: q(Math.max(Math.abs(dx), Math.abs(dy))) }) : setNodeSize(d.baseDoc, d.id, { w: q(dx), h: q(dy) });
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        break;
      }
      case "pathmove": {
        let delta = { x: p.x - d.start.x, y: p.y - d.start.y };
        if (!d.moved && Math.hypot(delta.x, delta.y) * st.view.zoom < 3) return;
        if (snapping) delta = { x: Math.round(delta.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(delta.y / (0.25 * CM)) * 0.25 * CM };
        st.dispatchFrom(d.base, translatePath(d.baseDoc, d.id, delta), { origin: "canvas", tx: d.tx });
        dragRef.current = { ...d, moved: true };
        break;
      }
      case "rotate": {
        // The handle sits straight above the node, i.e. at 90° when unrotated.
        let ang = (Math.atan2(p.y - d.center.y, p.x - d.center.x) * 180) / Math.PI - 90;
        ang = ((((ang + 180) % 360) + 360) % 360) - 180;
        ang = snapping ? Math.round(ang / 15) * 15 : Math.round(ang);
        if (ang === -180) ang = 180;
        const edits = setOption(d.baseDoc, d.id, "rotate", ang === 0 ? null : String(ang));
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        setDragBoth({ ...d, angle: ang });
        break;
      }
      case "nodelabel": {
        const delta = { x: p.x - d.start.x, y: p.y - d.start.y };
        if (!d.moved && Math.hypot(delta.x, delta.y) * st.view.zoom < 3) return;
        const edits = moveNodeLabel(d.baseDoc, d.owner, d.k, { x: d.startCenter.x + delta.x, y: d.startCenter.y + delta.y });
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        dragRef.current = { ...d, moved: true };
        break;
      }
      case "label": {
        const delta = { x: p.x - d.start.x, y: p.y - d.start.y };
        if (!d.moved && Math.hypot(delta.x, delta.y) * st.view.zoom < 3) return;
        const edits = moveLabel(d.baseDoc, d.id, { x: d.startCenter.x + delta.x, y: d.startCenter.y + delta.y }, { snap: snapping });
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        dragRef.current = { ...d, moved: true };
        break;
      }
      case "vertex": {
        let q = p;
        if (d.relBase) {
          // Relative tip: snap the offset (not the absolute point), so vectors
          // from an off-grid anchor can still be exactly horizontal/vertical.
          // Shift locks the direction to multiples of 45°.
          let v = { x: p.x - d.relBase.x, y: p.y - d.relBase.y };
          if (e.shiftKey) {
            const a = Math.round(Math.atan2(v.y, v.x) / (Math.PI / 4)) * (Math.PI / 4);
            const len = Math.hypot(v.x, v.y);
            v = { x: Math.cos(a) * len, y: Math.sin(a) * len };
            if (snapping) {
              const step = 0.25 * CM * (Math.abs(Math.cos(a)) > 0.1 && Math.abs(Math.sin(a)) > 0.1 ? Math.SQRT2 : 1);
              const l2 = Math.max(step, Math.round(len / step) * step);
              v = { x: Math.round(Math.cos(a) * l2 * 1e6) / 1e6, y: Math.round(Math.sin(a) * l2 * 1e6) / 1e6 };
            }
          } else if (snapping) v = { x: Math.round(v.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(v.y / (0.25 * CM)) * 0.25 * CM };
          q = { x: d.relBase.x + v.x, y: d.relBase.y + v.y };
        } else if (snapping) q = { x: Math.round(p.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(p.y / (0.25 * CM)) * 0.25 * CM };
        // Over a node's anchor: link the end to it, e.g. (R1.west). Unnamed nodes get a
        // name, and the code is reordered if the node is written after this line.
        const near = nearAnchors(d.baseDoc.scene, p, st.view.zoom, names);
        if (near.snap && !(d.pe.kind === "rel" && d.pe.rel === "+")) {
          const linked = linkCoordToAnchor(d.baseDoc, d.co.from, near.snap.ref.node, near.snap.ref.anchor);
          if (Array.isArray(linked)) {
            setAnchors({ shown: near.shown, snap: near.snap });
            st.dispatchFrom(d.base, linked, { origin: "canvas", tx: d.tx });
            break;
          }
        }
        // Over another line's end (an axis tip): link to it with a named coordinate.
        if (!(d.pe.kind === "rel" && d.pe.rel === "+")) {
          const ends = linkTargets(d.baseDoc, d.pathId, p).filter((t) => t.kind === "pathEnd");
          const end = linkTargetAt(d.baseDoc, ends, p, st.view.zoom);
          const linked = end && linkCoordToTarget(d.baseDoc, d.co.from, end);
          if (end && Array.isArray(linked)) {
            const hit: AnchorHit = { ref: { node: "" }, at: end.at, label: end.label };
            setAnchors({ shown: [...near.shown, hit], snap: hit });
            st.dispatchFrom(d.base, linked, { origin: "canvas", tx: d.tx });
            break;
          }
        }
        setAnchors(near.shown.length ? { shown: near.shown, snap: null } : { shown: [], snap: null });
        const edits = moveCoord(d.baseDoc, d.co, d.pe, d.scope, q, d.relBase);
        st.dispatchFrom(d.base, edits, { origin: "canvas", tx: d.tx });
        break;
      }
    }
  };

  const onPointerUp = () => {
    const d = dragRef.current;
    setDragBoth(null);
    setGuides([]);
    const st = useEditor.getState();
    if (!d) return;
    if (d.kind === "link") {
      if (d.target) st.run(attachNode(st.doc, d.id, d.target), { ok: `Linked: placed relative to ${d.target.label}. It now follows when that moves.`, select: [d.id] });
      else if (Math.hypot(d.cur.x - d.from.x, d.cur.y - d.from.y) * st.view.zoom > 8) st.notify("Drop on another object or a line end to link to it.");
      return;
    }
    if (d.kind === "box") {
      const minX = Math.min(d.start.x, d.cur.x);
      const maxX = Math.max(d.start.x, d.cur.x);
      const minY = Math.min(d.start.y, d.cur.y);
      const maxY = Math.max(d.start.y, d.cur.y);
      if (maxX - minX < 2 && maxY - minY < 2) return;
      const inBox = (q: Pt) => q.x >= minX && q.x <= maxX && q.y >= minY && q.y <= maxY;
      const ids: Id[] = [];
      for (const n of st.doc.scene.nodes.values()) if (!n.isLabel && inBox(n.center)) ids.push(n.id);
      for (const [id, ps] of st.doc.scene.paths) {
        const pts = ps.flatMap((p) => p.cmds.filter((c) => c.op !== "Z").map((c) => (c as { p: Pt }).p));
        if (pts.length && pts.every(inBox)) ids.push(id);
      }
      st.select(ids, d.additive ? "add" : "replace");
      return;
    }
    if (d.kind === "move") {
      if (!d.moved) return;
      // Offer "Place relative to …?" when an absolute node lines up with another.
      if (d.ids.length === 1) {
        const doc = useEditor.getState().doc;
        const it = doc.byId.get(d.primary);
        const sn = doc.scene.nodes.get(d.primary);
        if (it?.type === "node" && it.placement.kind === "at" && sn) {
          const s = suggestRelative(doc, sn.center, new Set([d.primary]), 0.02 * CM);
          if (s) st.set({ hint: { id: d.primary, target: s.target, label: `Place ${s.direction} of ${nodeName(doc, s.target)}?` } });
        }
        // Already relative, but now lined up with a nearer node: offer to re-place it (never automatic).
        if (it?.type === "node" && it.placement.kind === "relative" && sn) {
          const s = suggestReanchor(doc, d.primary, 0.02 * CM);
          const key = s && `${callName(doc, d.primary)}→${callName(doc, s.target)}`;
          if (s && key && !dismissedReanchor.has(key)) {
            const where = s.direction === "left" || s.direction === "right" ? `${s.direction} of` : s.direction;
            st.set({ hint: { id: d.primary, target: s.target, kind: "reanchor", key, label: `Place ${where} ${callName(doc, s.target)} instead?` } });
          }
        }
      }
      return;
    }
    if (d.kind === "vertex") setAnchors({ shown: [], snap: null });
    if (d.kind === "endpoint") {
      setAnchors({ shown: [], snap: null });
      const ref: AnchorRef | null = d.target?.ref ?? (d.over ? { node: d.over.id } : null);
      if (ref) st.run(reconnectEdge(st.doc, d.edgeId, d.end, ref), { ok: `Connected to ${d.target?.label ?? nodeName(st.doc, ref.node)}` });
      return;
    }
    if (d.kind === "create") {
      setAnchors({ shown: [], snap: null });
      createFrom(d);
    }
  };

  const createFrom = (d: Extract<Drag, { kind: "create" }>) => {
    const st = useEditor.getState();
    const doc = st.doc;
    const dist = Math.hypot(d.cur.x - d.start.x, d.cur.y - d.start.y);
    const pt = (h: AnchorHit | null, p: Pt): PathPoint => (h ? { ref: h.ref } : { pt: p });
    if (d.tool === "node" || d.tool === "rect" || d.tool === "circle") {
      const big = dist > 0.3 * CM;
      const center = big ? { x: (d.start.x + d.cur.x) / 2, y: (d.start.y + d.cur.y) / 2 } : d.start;
      const snapped = st.snap ? { x: Math.round(center.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(center.y / (0.25 * CM)) * 0.25 * CM } : center;
      const extra: string[] = [];
      if (big && d.tool === "rect") extra.push(`minimum width=${fmt(Math.abs(d.cur.x - d.start.x) / CM)}cm`, `minimum height=${fmt(Math.abs(d.cur.y - d.start.y) / CM)}cm`);
      const bw = Math.abs(d.cur.x - d.start.x);
      const bh = Math.abs(d.cur.y - d.start.y);
      const oval = big && d.tool === "circle" && Math.max(bw, bh) > 1.2 * Math.min(bw, bh);
      if (oval) extra.push(`minimum width=${fmt(bw / CM)}cm`, `minimum height=${fmt(bh / CM)}cm`);
      else if (big && d.tool === "circle") extra.push(`minimum size=${fmt(Math.max(bw, bh) / CM)}cm`);
      const r = addNode(doc, { center: snapped, text: d.tool === "node" ? "Text" : "", shape: d.tool === "node" ? "text" : d.tool === "rect" ? "rectangle" : oval ? "ellipse" : "circle", extra });
      const tx = `create${++txCounter.current}`;
      st.dispatch(r.edits, { origin: "canvas", tx, select: [r.name] });
      // Semantic by default: if it lines up with an existing node, place it relative to that node.
      const after = useEditor.getState().doc;
      const sn = after.scene.nodes.get(r.name);
      if (sn) {
        const s = suggestRelative(after, sn.center, new Set([r.name]), 0.02 * CM);
        if (s) {
          const rel = placeRelativeTo(after, r.name, s.target, { snap: true });
          if (Array.isArray(rel) && rel.length) useEditor.getState().dispatch(rel, { origin: "canvas", tx, select: [r.name] });
        }
      }
      const now = useEditor.getState().doc;
      const made = now.byId.get(r.name);
      if (edgesThrough(now, r.name).length) {
        useEditor.getState().notify("An arrow runs through the new box. Move the box, or drag the arrow's end.");
      } else if (made?.type === "node" && made.placement.kind === "at" && !freeTipShown) {
        freeTipShown = true;
        useEditor.getState().notify("Placed at a coordinate, not tied to any box. Drag one of its dots onto another box to tie them.");
      }
      useEditor.getState().set({ editingLabel: r.name, tool: "select" });
      return;
    }
    if (d.tool === "edge") {
      if (d.startRef && d.endRef && d.startRef.ref.node !== d.endRef.ref.node) {
        st.run(addEdge(doc, d.startRef.ref, d.endRef.ref), { ok: `Edge ${d.startRef.label} → ${d.endRef.label}` });
      } else if (d.startRef && dist > 0.2 * CM) {
        st.run(addPath(doc, "line", [pt(d.startRef, d.start), { pt: d.cur }], ["->"]));
      } else st.notify("Drag from one node to another to connect them.");
      return;
    }
    if (dist < 0.1 * CM) return;
    if (d.tool === "line") st.run(addPath(doc, "line", [pt(d.startRef, d.start), pt(d.endRef, d.cur)]));
    if (d.tool === "bezier") {
      const v = { x: d.cur.x - d.start.x, y: d.cur.y - d.start.y };
      const perp = { x: -v.y * 0.35, y: v.x * 0.35 };
      const c1 = { x: d.start.x + v.x / 3 + perp.x, y: d.start.y + v.y / 3 + perp.y };
      const c2 = { x: d.start.x + (2 * v.x) / 3 + perp.x, y: d.start.y + (2 * v.y) / 3 + perp.y };
      st.run(addPath(doc, "bezier", [pt(d.startRef, d.start), { pt: c1 }, { pt: c2 }, pt(d.endRef, d.cur)]));
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    // Pointer capture (set on pointerdown) retargets events to the <svg>, so
    // hit-test the actual point instead of trusting e.target.
    const hit = document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element);
    const target = hit.closest("[data-id]") as SVGElement | null;
    const st = useEditor.getState();
    if (target?.dataset.id) {
      const it = st.doc.byId.get(target.dataset.id);
      // An arrow: edit its label, or add one.
      if (it?.type === "edge" && !it.readonly) {
        const labelOf = (doc: ParsedDoc) => doc.diagram.items.find((x) => x.type === "node" && x.placement.kind === "onPath" && x.placement.owner === it.id);
        let label = labelOf(st.doc);
        if (!label) {
          st.dispatch(addEdgeLabel(st.doc, it.id), { origin: "canvas" });
          label = labelOf(useEditor.getState().doc);
        }
        if (label) useEditor.getState().set({ editingLabel: label.id, selection: [it.id] });
        return;
      }
      if (it?.type === "node" && !it.isCoordinate) {
        st.set({ editingLabel: it.id, selection: [it.id] });
        // If this node's editor was already open it isn't remounted, so focus it here.
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>('input[aria-label="Node label (LaTeX)"]');
          if (input && document.activeElement !== input) {
            input.focus();
            input.select();
          }
        });
      }
      return;
    }
    if (tool === "select") {
      const p = toWorld(e.clientX, e.clientY);
      const c = st.snap ? { x: Math.round(p.x / (0.25 * CM)) * 0.25 * CM, y: Math.round(p.y / (0.25 * CM)) * 0.25 * CM } : p;
      const r = addNode(st.doc, { center: c, text: "Text", shape: "text" });
      st.dispatch(r.edits, { origin: "canvas", select: [r.name] });
      useEditor.getState().set({ editingLabel: r.name });
    }
  };

  /* ── derived drawing ─────────────────────────────────────────────── */
  const selectedNodes = selection.map((id) => doc.scene.nodes.get(id)).filter((n): n is SceneNode => !!n);
  const selectedEdges = selection.map((id) => doc.byId.get(id)).filter((i) => i?.type === "edge");
  const selectedPaths = selection.map((id) => doc.byId.get(id)).filter((i): i is IRPath => i?.type === "path");
  const zoom = view.zoom;
  const px = (n: number) => n / zoom;

  // Relationship read-out while dragging a relatively-placed node.
  const relation = drag?.kind === "move" && drag.ids.length === 1 ? relationView(doc, drag.primary) : null;
  const absolute = !relation && drag?.kind === "move" && drag.ids.length === 1 ? absoluteText(doc, drag.primary) : null;
  const toScreen = (p: Pt) => ({ x: p.x * zoom + view.panX, y: -p.y * zoom + view.panY });

  const gridSize = CM * zoom;
  const minor = gridSize / 5;
  const cursor = drag?.kind === "pan" ? "grabbing" : tool === "pan" || spaceDown ? "grab" : tool === "select" ? "default" : "crosshair";

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#fbfaf6]" style={{ cursor }}>
      <svg
        ref={svgRef}
        className="absolute inset-0 h-full w-full touch-none select-none"
        role="application"
        aria-label="Diagram canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => useEditor.getState().set({ cursor: null })}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => {
          e.preventDefault();
          const hit = (document.elementFromPoint(e.clientX, e.clientY) ?? (e.target as Element)).closest("[data-id]") as SVGElement | null;
          const st = useEditor.getState();
          // Thin arrows are hard to hit exactly: fall back to the nearest object within a few pixels.
          const id = hit?.dataset.id ?? pickNear(st.doc, toWorld(e.clientX, e.clientY), 8 / st.view.zoom);
          if (!id || !st.doc.byId.has(id)) return setMenu(null);
          if (!useEditor.getState().selection.includes(id)) useEditor.getState().select([id]);
          const r = svgRef.current!.getBoundingClientRect();
          // Keep the menu inside the canvas (it is clipped at the edges).
          const mx = Math.max(4, Math.min(e.clientX - r.left, r.width - 210));
          // Open the Detach submenu to the left when there is no room on the right.
          setMenu({ x: mx, y: Math.max(4, Math.min(e.clientY - r.top, r.height - 240)), id, flip: mx + 210 + 300 > r.width });
        }}
      >
        <defs>
          <pattern id="grid-minor" width={minor} height={minor} patternUnits="userSpaceOnUse" x={view.panX} y={view.panY}>
            <path d={`M ${minor} 0 L 0 0 0 ${minor}`} fill="none" stroke="rgb(20 33 61 / 0.05)" strokeWidth="1" />
          </pattern>
          <pattern id="grid-major" width={gridSize} height={gridSize} patternUnits="userSpaceOnUse" x={view.panX} y={view.panY}>
            {zoom > 0.9 && <rect width={gridSize} height={gridSize} fill="url(#grid-minor)" />}
            <path d={`M ${gridSize} 0 L 0 0 0 ${gridSize}`} fill="none" stroke="rgb(20 33 61 / 0.11)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grid-major)" />
        {/* origin crosshair */}
        <g stroke="rgb(228 87 46 / 0.35)" strokeWidth="1">
          <line x1={view.panX - 8} x2={view.panX + 8} y1={view.panY} y2={view.panY} />
          <line x1={view.panX} x2={view.panX} y1={view.panY - 8} y2={view.panY + 8} />
        </g>

        <g transform={`translate(${view.panX} ${view.panY}) scale(${zoom})`}>
          {doc.scene.items.map((it) =>
            it.kind === "node" ? (
              <g key={it.id} data-id={it.isLabel ? it.ownerId : it.id} data-node-label={it.isLabel ? it.id : undefined} className={cn(tool === "select" && "cursor-move")}>
                <NodeView n={it} />
                <rect x={it.center.x - it.hw - 2} y={-it.center.y - it.hh - 2} width={2 * it.hw + 4} height={2 * it.hh + 4} fill="transparent" />
              </g>
            ) : (
              <g key={it.id} data-id={it.ownerId}>
                <PathView p={it} />
                <path d={cmdsToSvg(it.cmds, flip)} fill="none" stroke="transparent" strokeWidth={px(10)} />
              </g>
            ),
          )}

          {/* selection */}
          {selectedNodes.map((n) => {
            const resizable = selectedNodes.length === 1 && !n.readonly && n.shape !== "coordinate" && !n.isLabel;
            return (
            <g key={`sel-${n.id}`} transform={n.rotate ? `rotate(${-n.rotate} ${n.center.x} ${-n.center.y})` : undefined}>
              {resizable && (
                <g>
                  <line x1={n.center.x} x2={n.center.x} y1={-n.center.y - n.hh - n.outerSep - px(3)} y2={-n.center.y - n.hh - n.outerSep - px(20)} stroke="var(--accent)" strokeWidth={px(1)} pointerEvents="none" />
                  <circle
                    data-handle="rotate"
                    data-owner={n.id}
                    cx={n.center.x}
                    cy={-n.center.y - n.hh - n.outerSep - px(25)}
                    r={px(5)}
                    fill="#fff"
                    stroke="var(--accent)"
                    strokeWidth={px(1.5)}
                    style={{ cursor: "grab" }}
                  >
                    <title>Rotate (snaps to 15°, Alt for free)</title>
                  </circle>
                </g>
              )}
              <rect
                x={n.center.x - n.hw - n.outerSep - px(3)}
                y={-n.center.y - n.hh - n.outerSep - px(3)}
                width={2 * (n.hw + n.outerSep) + px(6)}
                height={2 * (n.hh + n.outerSep) + px(6)}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={px(1.25)}
                strokeDasharray={n.readonly ? `${px(3)} ${px(3)}` : undefined}
                pointerEvents="none"
              />
              {[...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => [sx, sy]))].map(([sx, sy], i) => (
                <rect
                  key={i}
                  data-handle={resizable ? "resize" : undefined}
                  data-owner={n.id}
                  x={n.center.x + sx * (n.hw + n.outerSep + px(3)) - px(resizable ? 4 : 2.5)}
                  y={-n.center.y + sy * (n.hh + n.outerSep + px(3)) - px(resizable ? 4 : 2.5)}
                  width={px(resizable ? 8 : 5)}
                  height={px(resizable ? 8 : 5)}
                  fill="#fff"
                  stroke="var(--accent)"
                  strokeWidth={px(1)}
                  pointerEvents={resizable ? undefined : "none"}
                  style={resizable ? { cursor: sx === sy ? "nwse-resize" : "nesw-resize" } : undefined}
                />
              ))}
              {/* link dots: drag one onto another object to place this node relative to it */}
              {selectedNodes.length === 1 &&
                tool === "select" &&
                !n.readonly &&
                !n.isLabel &&
                (
                  [
                    [1, 0],
                    [-1, 0],
                    [0, 1],
                    [0, -1],
                  ] as const
                ).map(([sx, sy]) => {
                  const ox = sx * Math.max(n.hw + n.outerSep + px(3), px(11));
                  const oy = sy * Math.max(n.hh + n.outerSep + px(3), px(11));
                  const a = ((n.rotate || 0) * Math.PI) / 180;
                  const world = { x: n.center.x + ox * Math.cos(a) - oy * Math.sin(a), y: n.center.y + ox * Math.sin(a) + oy * Math.cos(a) };
                  return (
                    <circle
                      key={`link-${sx}-${sy}`}
                      data-handle="link"
                      data-owner={n.id}
                      data-x={world.x}
                      data-y={world.y}
                      cx={n.center.x + ox}
                      cy={-n.center.y - oy}
                      r={px(4.5)}
                      fill="var(--accent)"
                      stroke="#fff"
                      strokeWidth={px(1.5)}
                      style={{ cursor: "crosshair" }}
                    >
                      <title>Drag onto another object to link to it</title>
                    </circle>
                  );
                })}
            </g>
            );
          })}
          {selectedEdges.map((e) => {
            const paths = doc.scene.paths.get(e!.id) ?? [];
            return paths.map((p) => {
              const first = p.cmds[0];
              const last = [...p.cmds].reverse().find((c) => c.op !== "Z");
              const tipEnd = p.tips.find((t) => Math.hypot(t.at.x - (last as { p: Pt }).p.x, t.at.y - (last as { p: Pt }).p.y) < 20);
              const endAt = tipEnd ? tipEnd.at : (last as { p: Pt }).p;
              return (
                <g key={`sel-${p.id}`}>
                  <path d={cmdsToSvg(p.cmds, flip)} fill="none" stroke="var(--accent)" strokeOpacity={0.35} strokeWidth={px(5)} pointerEvents="none" />
                  {first && first.op === "M" && <circle data-handle="from" data-owner={e!.id} cx={first.p.x} cy={-first.p.y} r={px(5)} fill="#fff" stroke="var(--accent)" strokeWidth={px(1.5)} className="cursor-pointer" />}
                  {last && <circle data-handle="to" data-owner={e!.id} cx={endAt.x} cy={-endAt.y} r={px(5)} fill="var(--accent)" stroke="#fff" strokeWidth={px(1.5)} className="cursor-pointer" />}
                </g>
              );
            });
          })}
          {selectedPaths.map((p) => {
            const hs = pathHandles(doc, p);
            return (
              <g key={`selp-${p.id}`}>
                {(doc.scene.paths.get(p.id) ?? []).map((sp) => (
                  <path key={sp.id} d={cmdsToSvg(sp.cmds, flip)} fill="none" stroke="var(--accent)" strokeOpacity={0.3} strokeWidth={px(5)} pointerEvents="none" />
                ))}
                {hs.map((h, i) => (
                  <rect
                    key={i}
                    data-handle="vertex"
                    data-owner={p.id}
                    data-index={i}
                    x={h.at.x - px(4)}
                    y={-h.at.y - px(4)}
                    width={px(8)}
                    height={px(8)}
                    rx={h.control ? px(4) : 0}
                    fill={h.control ? "#fff" : "var(--accent)"}
                    stroke="var(--accent)"
                    strokeWidth={px(1.25)}
                    className="cursor-move"
                  />
                ))}
              </g>
            );
          })}

          {/* alignment guides */}
          {guides.map((g, i) =>
            g.axis === "x" ? (
              <line key={i} x1={g.value} x2={g.value} y1={-g.to} y2={-g.from} stroke="var(--accent)" strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(3)}`} pointerEvents="none" />
            ) : (
              <line key={i} x1={g.from} x2={g.to} y1={-g.value} y2={-g.value} stroke="var(--accent)" strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(3)}`} pointerEvents="none" />
            ),
          )}

          {/* relationship dimension line */}
          {relation && (
            <g pointerEvents="none">
              {/* the node it is measured from */}
              <rect
                x={relation.ref.center.x - relation.ref.hw - relation.ref.outerSep - px(4)}
                y={-relation.ref.center.y - relation.ref.hh - relation.ref.outerSep - px(4)}
                width={2 * (relation.ref.hw + relation.ref.outerSep) + px(8)}
                height={2 * (relation.ref.hh + relation.ref.outerSep) + px(8)}
                rx={px(3)}
                fill="rgb(228 87 46 / 0.06)"
                stroke="var(--accent)"
                strokeWidth={px(1)}
                strokeDasharray={`${px(4)} ${px(3)}`}
              />
              {relation.legs.map(({ from: a, to: b }, i) => (
                <line key={i} x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} stroke="var(--accent)" strokeWidth={px(1)} />
              ))}
              {relation.nudge && <line x1={relation.nudge[0].x} y1={-relation.nudge[0].y} x2={relation.nudge[1].x} y2={-relation.nudge[1].y} stroke="var(--accent)" strokeWidth={px(1)} strokeDasharray={`${px(3)} ${px(2)}`} />}
              <circle cx={relation.legs[0].from.x} cy={-relation.legs[0].from.y} r={px(3)} fill="var(--accent)" />
              <circle cx={(relation.nudge?.[1] ?? relation.legs[relation.legs.length - 1].to).x} cy={-(relation.nudge?.[1] ?? relation.legs[relation.legs.length - 1].to).y} r={px(3)} fill="var(--accent)" />
            </g>
          )}

          {/* link drag: line ends you can drop on, the hovered target, and a rubber band */}
          {drag?.kind === "link" && (
            <g pointerEvents="none">
              {drag.targets.map((t, i) =>
                t.kind === "pathEnd" ? <circle key={i} cx={t.at.x} cy={-t.at.y} r={px(3.5)} fill="#fff" stroke="var(--accent)" strokeWidth={px(1)} /> : null,
              )}
              {drag.target?.kind === "node" &&
                (() => {
                  const tn = doc.scene.nodes.get(drag.target.id);
                  return tn ? <rect x={tn.center.x - tn.hw - tn.outerSep - px(4)} y={-tn.center.y - tn.hh - tn.outerSep - px(4)} width={2 * (tn.hw + tn.outerSep) + px(8)} height={2 * (tn.hh + tn.outerSep) + px(8)} rx={px(3)} fill="rgb(228 87 46 / 0.08)" stroke="var(--accent)" strokeWidth={px(1.5)} /> : null;
                })()}
              {drag.target?.kind === "pathEnd" && <circle cx={drag.target.at.x} cy={-drag.target.at.y} r={px(6)} fill="var(--accent)" stroke="#fff" strokeWidth={px(1.5)} />}
              <line x1={drag.from.x} y1={-drag.from.y} x2={(drag.target?.at ?? drag.cur).x} y2={-(drag.target?.at ?? drag.cur).y} stroke="var(--accent)" strokeWidth={px(1.5)} strokeDasharray={`${px(5)} ${px(3)}`} />
            </g>
          )}

          {/* box select */}
          {drag?.kind === "box" && (
            <rect
              x={Math.min(drag.start.x, drag.cur.x)}
              y={-Math.max(drag.start.y, drag.cur.y)}
              width={Math.abs(drag.cur.x - drag.start.x)}
              height={Math.abs(drag.cur.y - drag.start.y)}
              fill="rgb(228 87 46 / 0.06)"
              stroke="var(--accent)"
              strokeWidth={px(1)}
              strokeDasharray={`${px(4)} ${px(3)}`}
            />
          )}

          {/* creation previews */}
          {drag?.kind === "create" && (drag.tool === "rect" || drag.tool === "circle") && (
            <rect
              x={Math.min(drag.start.x, drag.cur.x)}
              y={-Math.max(drag.start.y, drag.cur.y)}
              width={Math.abs(drag.cur.x - drag.start.x)}
              height={Math.abs(drag.cur.y - drag.start.y)}
              rx={drag.tool === "circle" ? Math.abs(drag.cur.x - drag.start.x) / 2 : 0}
              ry={drag.tool === "circle" ? Math.abs(drag.cur.y - drag.start.y) / 2 : 0}
              fill="none"
              stroke="#14213d"
              strokeWidth={px(1)}
              strokeDasharray={`${px(4)} ${px(3)}`}
            />
          )}
          {drag?.kind === "create" && (drag.tool === "edge" || drag.tool === "line" || drag.tool === "bezier") && (
            <line x1={drag.start.x} y1={-drag.start.y} x2={drag.cur.x} y2={-drag.cur.y} stroke="var(--accent)" strokeWidth={px(1.5)} strokeDasharray={drag.tool === "bezier" ? `${px(5)} ${px(4)}` : undefined} />
          )}
          {drag?.kind === "endpoint" && <circle cx={drag.cur.x} cy={-drag.cur.y} r={px(5)} fill="var(--accent)" />}

          {/* anchors */}
          {anchors.shown.map((a, i) => (
            <circle key={i} cx={a.at.x} cy={-a.at.y} r={px(anchors.snap === a ? 4.5 : 2.5)} fill={anchors.snap === a ? "var(--accent)" : "#fff"} stroke="var(--accent)" strokeWidth={px(1)} pointerEvents="none" />
          ))}
        </g>
      </svg>

      {/* overlays in screen space */}
      {relation && (
        <>
          {/* each number sits on the gap it measures, so vertical and horizontal can't be mixed up */}
          {relation.legs.map((l, i) => {
            const a = toScreen(l.from);
            const b = toScreen(l.to);
            if (Math.hypot(b.x - a.x, b.y - a.y) < 18) return null;
            return (
              <div
                key={i}
                className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-sm bg-white px-1 text-[10px] font-medium leading-4 text-[#b33c17] ring-1 ring-[#e4572e]/40"
                style={{ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 }}
              >
                {l.label}
              </div>
            );
          })}
          <Chip x={toScreen(relation.under).x} y={toScreen(relation.under).y + 34}>
            {relation.text}
          </Chip>
        </>
      )}
      {absolute && (
        <Chip x={toScreen(absolute.under).x} y={toScreen(absolute.under).y + 34}>
          {absolute.text}
        </Chip>
      )}
      {drag?.kind === "rotate" && (
        <Chip x={drag.center.x * zoom + view.panX} y={-drag.center.y * zoom + view.panY - 18} mono>
          {`rotate=${drag.angle}`}
        </Chip>
      )}
      {anchors.snap && (
        <Chip x={anchors.snap.at.x * zoom + view.panX} y={-anchors.snap.at.y * zoom + view.panY - 18} mono>
          {anchors.snap.label}
        </Chip>
      )}
      {hint && <HintChip hint={hint} />}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          id={menu.id}
          flip={menu.flip}
          detached={DETACHED}
          onClose={() => setMenu(null)}
        />
      )}
      <LabelEditor />
      <Rulers w={size.w} h={size.h} />
    </div>
  );
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable || !!t.closest(".cm-editor"));
}

function Chip({ x, y, children, mono }: { x: number; y: number; children: React.ReactNode; mono?: boolean }) {
  return (
    <div
      className={cn("pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded border border-[#e4572e]/40 bg-white px-1.5 py-0.5 text-[11px] text-[#14213d] shadow-sm", mono && "font-mono")}
      style={{ left: x, top: y }}
    >
      {children}
    </div>
  );
}

/** The "placed at a coordinate" tip is shown once per session. */
let freeTipShown = false;

/**
 * Re-anchor suggestions that were dismissed or ignored (the chip went away
 * without a Yes): not offered again this session, so nudging doesn't nag.
 */
const dismissedReanchor = new Set<string>();
let acceptedHint: EditorState["hint"] = null;
if (typeof window !== "undefined") {
  useEditor.subscribe((s, prev) => {
    const h = prev.hint;
    if (h?.kind === "reanchor" && h.key && s.hint !== h && h !== acceptedHint) dismissedReanchor.add(h.key);
  });
}

function HintChip({ hint }: { hint: NonNullable<EditorState["hint"]> }) {
  const doc = useEditor((s) => s.doc);
  const view = useEditor((s) => s.view);
  const sn = doc.scene.nodes.get(hint.id);
  if (!sn) return null;
  const x = sn.center.x * view.zoom + view.panX;
  const y = -(sn.center.y + sn.hh) * view.zoom + view.panY - 10;
  const accept = () => {
    const st = useEditor.getState();
    acceptedHint = hint;
    if (hint.kind === "reanchor") {
      const t = st.doc.scene.nodes.get(hint.target);
      if (t) st.run(attachNode(st.doc, hint.id, { kind: "node", id: hint.target, label: callName(st.doc, hint.target), at: t.center }), { ok: `Now placed relative to ${callName(st.doc, hint.target)}.` });
    } else st.run(placeRelativeTo(st.doc, hint.id, hint.target, { snap: st.snap }), { ok: "Now placed relative. Dragging keeps the relationship." });
    st.set({ hint: null });
  };
  return (
    <div className="absolute z-10 flex -translate-x-1/2 -translate-y-full items-center gap-1 whitespace-nowrap rounded-md border border-[#e4572e]/50 bg-white py-0.5 pl-2 pr-0.5 text-xs text-[#14213d] shadow" style={{ left: x, top: y }}>
      <span>{hint.label}</span>
      <button className="rounded bg-[#b33c17] px-1.5 py-0.5 font-medium text-white hover:bg-[#9c3413]" onClick={accept}>
        Yes
      </button>
      <button className="rounded px-1 py-0.5 text-[#646c80] hover:bg-black/5" onClick={() => useEditor.getState().set({ hint: null })} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}

function LabelEditor() {
  const editing = useEditor((s) => s.editingLabel);
  // Keyed by node id: switching to another node starts from that node's text.
  return editing ? <LabelInput key={editing} editing={editing} /> : null;
}

function LabelInput({ editing }: { editing: Id }) {
  const doc = useEditor((s) => s.doc);
  const view = useEditor((s) => s.view);
  const ref = useRef<HTMLInputElement>(null);
  const it = doc.byId.get(editing);
  const sn = doc.scene.nodes.get(editing);
  const initial = it?.type === "node" ? it.text : "";
  const [value, setValue] = useState(initial);
  useEffect(() => {
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.select();
    });
  }, []);
  if (!sn || it?.type !== "node") return null;
  // Synchronous on purpose: a double-click on the node being edited blurs this
  // input first, and a late close would leave the reopened editor without focus.
  const commit = () => {
    const st = useEditor.getState();
    if (value !== initial) st.dispatch(setNodeText(st.doc, editing, value), { origin: "canvas" });
    if (useEditor.getState().editingLabel === editing) useEditor.getState().set({ editingLabel: null });
  };
  return (
    <input
      ref={ref}
      aria-label="Node label (LaTeX)"
      className="absolute z-20 -translate-x-1/2 -translate-y-1/2 rounded border-2 border-[#e4572e] bg-white px-1.5 py-0.5 text-center font-mono text-xs text-[#14213d] shadow-lg outline-none"
      style={{ left: sn.center.x * view.zoom + view.panX, top: -sn.center.y * view.zoom + view.panY, minWidth: Math.max(80, 2 * sn.hw * view.zoom) }}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") useEditor.getState().set({ editingLabel: null });
      }}
    />
  );
}

/** Rulers in cm along the top and left edges. */
function Rulers({ w, h }: { w: number; h: number }) {
  const view = useEditor((s) => s.view);
  const step = CM * view.zoom;
  const every = step < 24 ? Math.ceil(24 / step) : 1;
  const ticksX: { x: number; v: number }[] = [];
  const startX = Math.floor(-view.panX / step);
  for (let i = startX; i * step + view.panX < w; i++) if (i % every === 0) ticksX.push({ x: i * step + view.panX, v: i });
  const ticksY: { y: number; v: number }[] = [];
  const startY = Math.floor(-view.panY / step);
  for (let i = startY; i * step + view.panY < h; i++) if (i % every === 0) ticksY.push({ y: i * step + view.panY, v: -i });
  return (
    <>
      <svg className="pointer-events-none absolute left-0 top-0 h-4 w-full border-b border-[#d8d3c5] bg-[#f4f2ec]/90" aria-hidden>
        {ticksX.map((t) => (
          <g key={t.v}>
            <line x1={t.x} x2={t.x} y1={9} y2={16} stroke="#8a8f9c" />
            <text x={t.x + 2} y={8} fontSize="8" fill="#646c80" fontFamily="var(--font-geist-mono)">
              {t.v}
            </text>
          </g>
        ))}
      </svg>
      <svg className="pointer-events-none absolute left-0 top-0 h-full w-4 border-r border-[#d8d3c5] bg-[#f4f2ec]/90" aria-hidden>
        {ticksY.map((t) => (
          <g key={t.v}>
            <line y1={t.y} y2={t.y} x1={9} x2={16} stroke="#8a8f9c" />
            <text x={1} y={t.y - 2} fontSize="8" fill="#646c80" fontFamily="var(--font-geist-mono)">
              {t.v}
            </text>
          </g>
        ))}
      </svg>
    </>
  );
}

/** Right-click menu for a canvas object. */
type MenuItem = { label: string; hint?: string; disabled?: boolean; sep?: boolean; sub?: MenuItem[]; run: () => void };

function ContextMenu({ x, y, id, flip, detached, onClose }: { x: number; y: number; id: Id; flip: boolean; detached: Map<string, DetachedEnd[]>; onClose: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const st = useEditor.getState();
  const doc = st.doc;
  const it = doc.byId.get(id);
  if (!it) return null;
  const node = it.type === "node" ? it : null;
  const ends = node?.name ? detached.get(node.name) : undefined;
  const canReattach = !!ends && reattachWires(doc, ends).length > 0;
  const items: MenuItem[] = [];
  if (node && !node.isCoordinate) {
    items.push({ label: "Edit label", run: () => st.set({ editingLabel: id, selection: [id] }) });
    const pt = doc.scene.nodes.get(id)?.style.fontSize ?? 10;
    items.push({ label: "Larger text", hint: "Ctrl+]", disabled: !!node.readonly || pt >= 24.8, run: () => st.run(stepFontSize(doc, node, 1)) });
    items.push({ label: "Smaller text", hint: "Ctrl+[", disabled: !!node.readonly || pt <= 5.1, run: () => st.run(stepFontSize(doc, node, -1)) });
  }
  // "Detach": every relationship of this object (for a label on an arrow, the arrow's).
  const relId = node?.placement.kind === "onPath" ? node.placement.owner : id;
  const rels = relationsOf(doc, relId);
  const detach = (list: Relation[]) => {
    const r = detachRelations(useEditor.getState().doc, list);
    if (!r.edits.length) return;
    for (const e of r.ends) detached.set(e.name, [...(detached.get(e.name) ?? []), e]);
    st.dispatch(r.edits, { origin: "canvas", select: [relId] });
    st.notify(`${list.length > 1 ? "Detached" : `Detached: ${list[0].label}`}. To link again, right-click → Attach to${r.ends.length ? " or Reattach wires" : ""}.`);
  };
  const sub: MenuItem[] = rels.map((r) => ({ label: r.label, run: () => detach([r]) }));
  if (rels.length > 1) sub.push({ label: "All of the above", sep: true, run: () => detach(rels) });
  items.push({ label: node?.placement.kind === "onPath" ? "Detach arrow" : "Detach", hint: rels.length ? undefined : "nothing attached", disabled: !rels.length, sub, run: () => {} });

  // "Attach to": build a relationship from where things are now.
  const attachList = (targets: LinkTarget[], make: (t: LinkTarget) => ReturnType<typeof attachNode>, what: string): MenuItem[] =>
    targets.slice(0, 10).map((t) => ({
      label: t.label,
      run: () => st.run(make(t), { ok: `${what} ${t.label}. It now follows when that moves.` }),
    }));
  const relItem = doc.byId.get(relId);
  if (node && node.placement.kind !== "onPath") {
    const targets = linkTargets(doc, id);
    items.push({ label: "Attach to", hint: targets.length ? undefined : "nothing nearby", disabled: !targets.length || !!node.readonly, sub: attachList(targets, (t) => attachNode(useEditor.getState().doc, id, t), "Placed relative to"), run: () => {} });
    const touching = touchingCount(doc, id);
    if (touching) items.push({ label: `Connect ${touching} touching wire end${touching > 1 ? "s" : ""}`, run: () => st.run(connectTouching(useEditor.getState().doc, id), { ok: `Wires connected to ${displayName(doc, id)}.` }) });
    if (ends) {
      items.push({
        label: "Reattach wires",
        hint: canReattach ? `${ends.length} detached` : "ends were moved",
        disabled: !canReattach,
        run: () => {
          const edits = reattachWires(useEditor.getState().doc, ends);
          if (!edits.length) return;
          detached.delete(node.name!);
          st.dispatch(edits, { origin: "canvas", select: [id] });
          st.notify(`Detached wires reattached to ${node.name} where it is now.`);
        },
      });
    }
  } else if (relItem && (relItem.type === "path" || relItem.type === "edge")) {
    for (const end of ["start", "end"] as const) {
      const p = pathEndPoint(doc, relId, end);
      const targets = p ? linkTargets(doc, relId, p) : [];
      items.push({
        label: `Attach ${end} to`,
        hint: p ? (targets.length ? undefined : "nothing nearby") : "set by code",
        disabled: !p || !targets.length,
        sub: attachList(targets, (t) => attachPathEnd(useEditor.getState().doc, relId, end, t), `${end === "start" ? "Start" : "End"} attached to`),
        run: () => {},
      });
    }
  }
  items.push({ label: "Delete", run: () => st.run(deleteItems(doc, [id])) });
  return (
    <div
      role="menu"
      aria-label="Object menu"
      className="absolute z-30 min-w-48 rounded-md border border-rule bg-paper p-1 text-sm text-ink shadow-lg"
      style={{ left: x, top: y }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((m, i) => (
        <div key={`${i}-${m.label}`} className="relative" onMouseEnter={() => setOpen(m.sub ? i : null)}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup={m.sub ? "menu" : undefined}
            aria-expanded={m.sub ? open === i : undefined}
            disabled={m.disabled}
            onClick={() => {
              if (m.sub) return setOpen(open === i ? null : i);
              onClose();
              m.run();
            }}
            className={ITEM_CLS}
          >
            <span>{m.label}</span>
            {m.hint && <span className="font-mono text-[11px] text-ink-2">{m.hint}</span>}
            {m.sub && !m.disabled && <span className="text-ink-2">{flip ? "‹" : "›"}</span>}
          </button>
          {m.sub && open === i && !m.disabled && (
            <div role="menu" aria-label={m.label} className={`absolute top-[-5px] z-40 max-h-80 w-max max-w-80 overflow-y-auto rounded-md border border-rule bg-paper p-1 shadow-lg ${flip ? "right-full mr-1" : "left-full ml-1"}`}>
              {m.sub.map((c, j) => (
                <button
                  key={`${j}-${c.label}`}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onClose();
                    c.run();
                  }}
                  className={`${ITEM_CLS} ${c.sep ? "mt-1 border-t border-rule pt-1.5" : ""}`}
                >
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const ITEM_CLS = "flex w-full items-center justify-between gap-4 rounded px-2 py-1 text-left hover:bg-paper-2 disabled:cursor-default disabled:opacity-45 disabled:hover:bg-transparent";

/**
 * The link target under the pointer: a line end within a few pixels first
 * (they are small), else the smallest node whose box contains the point.
 */
function linkTargetAt(doc: ParsedDoc, targets: LinkTarget[], p: Pt, zoom: number): LinkTarget | null {
  let best: LinkTarget | null = null;
  let bd = 14 / zoom;
  for (const t of targets) {
    if (t.kind !== "pathEnd") continue;
    const d = Math.hypot(t.at.x - p.x, t.at.y - p.y);
    if (d < bd) {
      bd = d;
      best = t;
    }
  }
  if (best) return best;
  let area = Infinity;
  const pad = 6 / zoom;
  for (const t of targets) {
    if (t.kind !== "node") continue;
    const sn = doc.scene.nodes.get(t.id);
    if (!sn) continue;
    const hw = sn.hw + sn.outerSep + pad;
    const hh = sn.hh + sn.outerSep + pad;
    if (Math.abs(p.x - sn.center.x) <= hw && Math.abs(p.y - sn.center.y) <= hh && hw * hh < area) {
      area = hw * hh;
      best = t;
    }
  }
  return best;
}

/** Nearest node or path to p within tol (world units), for forgiving right-clicks. */
function pickNear(doc: ParsedDoc, p: Pt, tol: number): Id | undefined {
  let best: { id: Id; d: number } | undefined;
  const consider = (id: Id, d: number) => {
    if (d <= tol && (!best || d < best.d)) best = { id, d };
  };
  for (const n of doc.scene.nodes.values()) {
    const dx = Math.max(0, Math.abs(p.x - n.center.x) - n.hw);
    const dy = Math.max(0, Math.abs(p.y - n.center.y) - n.hh);
    consider(n.isLabel ? n.ownerId : n.id, Math.hypot(dx, dy));
  }
  for (const [id, parts] of doc.scene.paths) {
    for (const part of parts) {
      let prev: Pt | null = null;
      for (const c of part.cmds) {
        if (c.op === "Z") continue;
        const q = (c as { p: Pt }).p;
        if (prev && c.op !== "M") {
          const vx = q.x - prev.x;
          const vy = q.y - prev.y;
          const L = vx * vx + vy * vy || 1;
          const t = Math.max(0, Math.min(1, ((p.x - prev.x) * vx + (p.y - prev.y) * vy) / L));
          consider(id, Math.hypot(p.x - (prev.x + t * vx), p.y - (prev.y + t * vy)));
        }
        prev = q;
      }
    }
  }
  return best?.id;
}
