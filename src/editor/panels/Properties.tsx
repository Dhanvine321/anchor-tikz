"use client";
/**
 * Properties panel: edits the selected object's options. Every control maps to
 * one core op, so changes are minimal text patches (and undoable).
 */
import { useState } from "react";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical, ArrowDownToLine, ArrowUpToLine, CircleDashed, Group, Rows3, StretchHorizontal, StretchVertical, Trash2 } from "lucide-react";
import type { Id, IREdge, IRNode, IRPath, Item } from "@/core/ir";
import { DIRECTIONS } from "@/core/ir";
import {
  align,
  ARROW_KEYS,
  arrangeInCircle,
  DASH_KEYS,
  deleteItems,
  distribute,
  group,
  itemOptionKeys,
  renameNode,
  repeatAsArray,
  setAbsolutePlacement,
  setExclusiveKey,
  setNodeSize,
  setNodeText,
  setOption,
  setRelativePlacement,
  WIDTH_KEYS,
  zOrder,
  type AlignMode,
} from "@/core/ops/edit";
import { setEdgeLabel, setEdgeRoute } from "@/core/ops/edge";
import { attachNode, linkTargets, type LinkTarget } from "@/core/ops/link";
import { fromStyles } from "@/core/ops/inherited";
import { fmt, PT_PER } from "@/core/tikz/units";
import { Button, Field, Input, Select, Tip } from "@/components/ui";
import { useEditor } from "../store";
import { FONT_SIZES, FONT_STYLES, setFontSize, setFontStyle, sizeIndex, splitFont } from "../font";

const SHAPE_KEYS = ["rectangle", "circle", "ellipse", "diamond", "trapezium"];
const SWATCHES = ["none", "white", "blue!15", "red!15", "green!15", "yellow!30", "orange!25", "gray!20", "black!80"];

function useCommit<T extends string>(value: T, commit: (v: string) => void) {
  const [v, setV] = useState<string>(value);
  const [prev, setPrev] = useState<string>(value);
  if (value !== prev) {
    // The document changed underneath the input (undo, canvas edit): show the new value.
    setPrev(value);
    setV(value);
  }
  return {
    value: v,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV(e.target.value),
    onBlur: () => v !== value && commit(v),
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      e.stopPropagation();
      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      if (e.key === "Escape") setV(value);
    },
  };
}

function optValue(it: Item, key: string): string | undefined {
  const opts = it.type === "node" ? it.options : it.type === "edge" ? [...it.options, ...it.connOptions] : it.type === "path" ? it.options : [];
  const o = [...opts].reverse().find((x) => x.key === key);
  return o ? (o.value ?? "") : undefined;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2 border-b border-rule px-3 py-3">
      <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{title}</h3>
      {children}
    </section>
  );
}

function Swatches({ value, onPick }: { value?: string; onPick: (v: string | null) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-label={`Use ${c}`}
          onClick={() => onPick(c === "none" ? null : c)}
          className="size-5 rounded border border-rule data-[on=true]:ring-2 data-[on=true]:ring-accent"
          data-on={value === c || (c === "none" && value === undefined)}
          style={{ background: c === "none" ? "repeating-linear-gradient(45deg,#fff 0 3px,#e5e5e5 3px 6px)" : swatchCss(c) }}
        />
      ))}
    </div>
  );
}

function swatchCss(c: string): string {
  const base: Record<string, [number, number, number]> = { white: [255, 255, 255], blue: [0, 0, 255], red: [255, 0, 0], green: [0, 255, 0], yellow: [255, 255, 0], orange: [255, 128, 0], gray: [128, 128, 128], black: [0, 0, 0] };
  const [name, pct] = c.split("!");
  const rgb = base[name] ?? [0, 0, 0];
  const p = pct ? Number(pct) / 100 : 1;
  return `rgb(${rgb.map((x) => Math.round(x * p + 255 * (1 - p))).join(",")})`;
}

export function Properties() {
  const selection = useEditor((s) => s.selection);
  const doc = useEditor((s) => s.doc);
  const items = selection.map((id) => doc.byId.get(id)).filter((x): x is Item => !!x);
  if (!items.length) return <EmptyProps />;
  if (items.length > 1) return <MultiProps ids={items.map((i) => i.id)} />;
  const it = items[0];
  if (it.type === "node") return <NodeProps n={it} />;
  if (it.type === "edge") return <EdgeProps e={it} />;
  if (it.type === "path") return <PathProps p={it} />;
  return (
    <Section title="Raw code">
      <p className="text-xs text-ink-2">Anchor keeps this block exactly as written ({it.reason}). Edit it in the Code tab.</p>
      <pre className="max-h-48 overflow-auto rounded bg-paper-2 p-2 font-mono text-[11px]">{it.sourceText}</pre>
    </Section>
  );
}

function EmptyProps() {
  const doc = useEditor((s) => s.doc);
  const nodes = doc.diagram.items.filter((i) => i.type === "node").length;
  return (
    <div className="space-y-3 p-4 text-xs text-ink-2">
      <p>Select an object to edit its options. {nodes ? `${nodes} nodes in this picture.` : ""}</p>
      <ul className="space-y-1.5 text-muted">
        <li>
          <kbd className="font-mono text-ink">N</kbd> text node · <kbd className="font-mono text-ink">R</kbd> rectangle · <kbd className="font-mono text-ink">C</kbd> circle
        </li>
        <li>
          <kbd className="font-mono text-ink">E</kbd> drag between nodes to connect
        </li>
        <li>Double-click a node to edit its label</li>
        <li>Hold Alt while dragging to turn snapping off</li>
      </ul>
    </div>
  );
}

function ReadonlyBanner({ reason }: { reason?: string }) {
  if (!reason) return null;
  return <div className="mx-3 mt-3 rounded-md border border-dashed border-rule bg-paper-2 px-2 py-1.5 text-[11px] text-ink-2">{reason}</div>;
}

function NodeProps({ n }: { n: IRNode }) {
  const st = useEditor.getState;
  const run = (r: Parameters<ReturnType<typeof st>["run"]>[0], tx?: string) => st().run(r, { tx });
  const doc = useEditor((s) => s.doc);
  const sn = doc.scene.nodes.get(n.id);
  const name = useCommit(n.name ?? "", (v) => run(renameNode(st().doc, n.id, v)));
  const text = useCommit(n.text, (v) => run(setNodeText(st().doc, n.id, v)));
  const keys = itemOptionKeys(n);
  // Values the node's styles set, shown where the node doesn't set its own.
  const inh = (k: string[]) => fromStyles(doc, n, k);
  const inhShape = inh(SHAPE_KEYS);
  const inhFill = inh(["fill"]);
  const inhCorners = inh(["rounded corners", "sharp corners"]);
  const inhW = inh(["minimum width", "minimum size"]);
  const inhH = inh(["minimum height", "minimum size"]);
  const inhD = inh(["minimum size", "minimum width"]);
  const from = (i?: { value: string; style: string }) => (i ? `${i.value || "on"} (from ${i.style})` : undefined);
  const shape = SHAPE_KEYS.find((k) => keys.includes(k) || optValue(n, "shape") === k) ?? inhShape?.key ?? (n.isCoordinate ? "coordinate" : "rectangle");
  const ownCorners = keys.includes("rounded corners") ? "rounded" : keys.includes("sharp corners") ? "sharp" : null;
  const styleCorners = inhCorners ? (inhCorners.key === "rounded corners" ? "rounded" : "sharp") : "sharp";
  const corners = ownCorners ?? styleCorners;
  const setCorners = (v: string) => {
    // Back to what the style says: drop the node's own setting; otherwise override it.
    if (v === styleCorners) run(setOption(st().doc, n.id, "rounded corners", null, ["sharp corners"]));
    else run(setOption(st().doc, n.id, v === "rounded" ? "rounded corners" : "sharp corners", true, [v === "rounded" ? "sharp corners" : "rounded corners"]));
  };
  const pl = n.placement;
  const isRel = pl.kind === "relative";
  // Any other node, nearest first. Unnamed ones get a name when picked; one written
  // later is moved up in the code (TikZ needs it defined first). Picking keeps this node in place.
  const targets = linkTargets(doc, n.id).filter((t): t is Extract<LinkTarget, { kind: "node" }> => t.kind === "node");
  const relDist = isRel && pl.distance ? pl.distance.map((d) => `${fmt(d.value)}${d.unit}`).join(" and ") : "";
  const relTarget = isRel ? (doc.byId.get(pl.of.node) as IRNode | undefined)?.name ?? "" : "";
  const dist = useCommit(relDist, (v) => isRel && run(setRelativePlacement(st().doc, n.id, pl.direction, v, relTarget + (pl.of.anchor ? `.${pl.of.anchor}` : ""))));
  const CM = PT_PER.cm;
  const ax = pl.kind === "at" && pl.point?.kind === "xy" ? `${fmt(pl.point.x.value)}${pl.point.x.unit}` : sn ? fmt(sn.center.x / CM) : "0";
  const ay = pl.kind === "at" && pl.point?.kind === "xy" ? `${fmt(pl.point.y.value)}${pl.point.y.unit}` : sn ? fmt(sn.center.y / CM) : "0";
  const xIn = useCommit(ax, (v) => run(setAbsolutePlacement(st().doc, n.id, v, ay)));
  const yIn = useCommit(ay, (v) => run(setAbsolutePlacement(st().doc, n.id, ax, v)));
  const minSize = optValue(n, "minimum size");
  const minW = useCommit(optValue(n, "minimum width") ?? minSize ?? "", (v) => run(setNodeSize(st().doc, n.id, { w: v })));
  const minH = useCommit(optValue(n, "minimum height") ?? minSize ?? "", (v) => run(setNodeSize(st().doc, n.id, { h: v })));
  const minD = useCommit(minSize ?? optValue(n, "minimum width") ?? "", (v) => run(setNodeSize(st().doc, n.id, { size: v })));
  const fill = useCommit(optValue(n, "fill") ?? "", (v) => run(setOption(st().doc, n.id, "fill", v || null)));
  const rot = useCommit(optValue(n, "rotate") ?? "", (v) => run(setOption(st().doc, n.id, "rotate", v.trim() && Number(v) !== 0 ? v.trim() : null)));
  const styles = doc.diagram.styles.filter((s) => !s.name.startsWith("every "));

  return (
    <div>
      <ReadonlyBanner reason={n.readonly} />
      <Section title={n.isCoordinate ? "Coordinate" : "Node"}>
        <Field label="Name" hint="TikZ name used in (name) references">
          <Input {...name} placeholder="unnamed" aria-label="Node name" />
        </Field>
        {!n.isCoordinate && (
          <Field label="Label" hint="LaTeX; use $…$ for math">
            <Input {...text} aria-label="Node label" />
          </Field>
        )}
      </Section>
      {!n.readonly && (
        <Section title="Position">
          <div className="flex gap-1">
            <Button size="sm" variant="outline" data-active={isRel} className={isRel ? "border-accent" : ""} onClick={() => !isRel && targets[0] && run(attachNode(st().doc, n.id, targets[0]))} disabled={!targets.length}>
              Relative
            </Button>
            <Button size="sm" variant="outline" className={!isRel ? "border-accent" : ""} onClick={() => isRel && sn && run(setAbsolutePlacement(st().doc, n.id, fmt(sn.center.x / CM), fmt(sn.center.y / CM)))}>
              Absolute
            </Button>
          </div>
          {isRel ? (
            <>
              <Field label="Direction">
                <Select ariaLabel="Direction" value={pl.direction} options={DIRECTIONS} onChange={(v) => run(setRelativePlacement(st().doc, n.id, v, relDist, relTarget))} />
              </Field>
              <Field label="Distance" hint="Empty = node distance; 'v and h' for diagonals">
                <Input {...dist} placeholder="node distance" aria-label="Distance" />
              </Field>
              <Field label="Of">
                <Select
                  ariaLabel="Relative to"
                  value={pl.of.node}
                  options={targets.map((t) => ({ value: t.id, label: t.label }))}
                  onChange={(v) => {
                    const t = targets.find((x) => x.id === v);
                    if (t) run(attachNode(st().doc, n.id, t));
                  }}
                />
              </Field>
            </>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field label="x">
                <Input {...xIn} aria-label="x" />
              </Field>
              <Field label="y">
                <Input {...yIn} aria-label="y" />
              </Field>
            </div>
          )}
        </Section>
      )}
      {!n.isCoordinate && (
        <Section title="Appearance">
          {styles.length > 0 && (
            <Field label="Styles">
              <div className="flex flex-wrap gap-1">
                {styles.map((s) => {
                  const on = n.styleRefs.includes(s.name);
                  return (
                    <button key={s.name} type="button" onClick={() => run(setOption(st().doc, n.id, s.name, on ? null : true))} className={`rounded-full border px-2 py-0.5 font-mono text-[11px] ${on ? "border-accent bg-accent-soft text-ink" : "border-rule text-ink-2 hover:border-ink-2"}`}>
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </Field>
          )}
          <Field label="Shape">
            <Select ariaLabel="Shape" value={shape} options={SHAPE_KEYS.map((v) => ({ value: v, label: inhShape && v === inhShape.key && !keys.includes(v) ? `${v} (from ${inhShape.style})` : v }))} onChange={(v) => run(setExclusiveKey(st().doc, n.id, v === "rectangle" && !keys.includes("rectangle") ? null : v, SHAPE_KEYS))} />
          </Field>
          <Field label="Border">
            <div className="flex items-center gap-2">
              <input type="checkbox" aria-label="Draw border" checked={sn?.style.draw ?? false} onChange={(e) => run(setOption(st().doc, n.id, "draw", e.target.checked ? true : null))} />
              <Select ariaLabel="Line width" value={WIDTH_KEYS.find((k) => keys.includes(k)) ?? ""} options={[{ value: "", label: "default width" }, ...WIDTH_KEYS]} onChange={(v) => run(setExclusiveKey(st().doc, n.id, v || null, WIDTH_KEYS))} />
            </div>
          </Field>
          <Field label="Fill">
            <div className="space-y-1.5">
              <Swatches value={optValue(n, "fill") ?? inhFill?.value} onPick={(v) => run(setOption(st().doc, n.id, "fill", v))} />
              <Input {...fill} placeholder={from(inhFill) ?? "e.g. blue!20"} aria-label="Fill colour" />
            </div>
          </Field>
          <Field label="Rotate" hint="degrees, anticlockwise; or drag the ring above a selected node">
            <Input {...rot} placeholder="0" aria-label="Rotate" />
          </Field>
          <Field label="Corners">
            <Select
              ariaLabel="Corners"
              value={corners}
              options={["sharp", "rounded"].map((v) => ({ value: v, label: inhCorners && v === styleCorners ? `${v} (from ${inhCorners.style})` : v }))}
              onChange={setCorners}
            />
          </Field>
          {shape === "circle" ? (
            <Field label="Diameter" hint="minimum size; switch shape to ellipse for separate width and height">
              <Input {...minD} placeholder={from(inhD) ?? "—"} aria-label="Minimum size" />
            </Field>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Width">
                <Input {...minW} placeholder={from(inhW) ?? "—"} aria-label="Minimum width" />
              </Field>
              <Field label="Height">
                <Input {...minH} placeholder={from(inhH) ?? "—"} aria-label="Minimum height" />
              </Field>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Field label="Text size">
              <Select
                ariaLabel="Text size"
                value={String(sizeIndex(sn?.style.fontSize ?? 10))}
                options={FONT_SIZES.map((f, i) => ({ value: String(i), label: f.label }))}
                onChange={(v) => run(setFontSize(st().doc, n, FONT_SIZES[Number(v)].cmd))}
              />
            </Field>
            <Field label="Text style">
              <Select
                ariaLabel="Text style"
                value={FONT_STYLES.some((f) => f.value === splitFont(optValue(n, "font")).rest) ? splitFont(optValue(n, "font")).rest : ""}
                options={FONT_STYLES}
                onChange={(v) => run(setFontStyle(st().doc, n, v))}
              />
            </Field>
          </div>
        </Section>
      )}
      <ObjectActions ids={[n.id]} single={n} />
    </div>
  );
}

function StrokeFields({ it }: { it: IREdge | IRPath }) {
  const st = useEditor.getState;
  const run = (r: Parameters<ReturnType<typeof st>["run"]>[0]) => st().run(r);
  const keys = itemOptionKeys(it);
  const arrow = ARROW_KEYS.find((k) => keys.includes(k)) ?? "-";
  const color = useCommit(optValue(it, "draw") ?? optValue(it, "color") ?? "", (v) => run(setOption(st().doc, it.id, "draw", v || null)));
  return (
    <>
      <Field label="Arrow">
        <Select ariaLabel="Arrow tips" value={arrow} options={ARROW_KEYS.map((k) => ({ value: k, label: k === "-" ? "none" : k }))} onChange={(v) => run(setExclusiveKey(st().doc, it.id, v === "-" ? null : v, ARROW_KEYS))} />
      </Field>
      <Field label="Width">
        <Select ariaLabel="Line width" value={WIDTH_KEYS.find((k) => keys.includes(k)) ?? ""} options={[{ value: "", label: "default" }, ...WIDTH_KEYS]} onChange={(v) => run(setExclusiveKey(st().doc, it.id, v || null, WIDTH_KEYS))} />
      </Field>
      <Field label="Dash">
        <Select ariaLabel="Dash pattern" value={DASH_KEYS.find((k) => keys.includes(k)) ?? "solid"} options={DASH_KEYS} onChange={(v) => run(setExclusiveKey(st().doc, it.id, v === "solid" ? null : v, DASH_KEYS))} />
      </Field>
      <Field label="Colour">
        <Input {...color} placeholder="black" aria-label="Line colour" />
      </Field>
    </>
  );
}

function EdgeProps({ e }: { e: IREdge }) {
  const doc = useEditor((s) => s.doc);
  const st = useEditor.getState;
  const run = (r: Parameters<ReturnType<typeof st>["run"]>[0]) => st().run(r);
  const name = (id: Id) => (doc.byId.get(id) as IRNode | undefined)?.name ?? id;
  const label = doc.diagram.items.find((i): i is IRNode => i.type === "node" && i.placement.kind === "onPath" && i.placement.owner === e.id);
  const lab = useCommit(label?.text ?? "", (v) => run(setEdgeLabel(st().doc, e.id, v)));
  const route = e.route.kind === "bend" ? `bend ${e.route.side}` : e.route.kind === "hv" ? "|-" : e.route.kind === "vh" ? "-|" : e.route.kind === "outIn" ? "out/in" : "--";
  return (
    <div>
      <ReadonlyBanner reason={e.readonly} />
      <Section title="Edge">
        <p className="font-mono text-xs text-ink">
          ({name(e.from.node)}
          {e.from.anchor ? `.${e.from.anchor}` : ""}) → ({name(e.to.node)}
          {e.to.anchor ? `.${e.to.anchor}` : ""})
        </p>
        <p className="text-[11px] text-muted">Drag an endpoint handle onto another node or anchor to reconnect.</p>
        <Field label="Route">
          <Select ariaLabel="Route" value={route} options={["--", "|-", "-|", "bend left", "bend right", ...(route === "out/in" ? ["out/in"] : [])]} onChange={(v) => v !== "out/in" && run(setEdgeRoute(st().doc, e.id, v))} />
        </Field>
        <Field label="Label">
          <Input {...lab} placeholder="none" aria-label="Edge label" />
        </Field>
        <StrokeFields it={e} />
        {!e.src.sole && <p className="text-[11px] text-muted">Style changes apply to every connection in this \draw statement.</p>}
      </Section>
      <ObjectActions ids={[e.id]} />
    </div>
  );
}

function PathProps({ p }: { p: IRPath }) {
  const st = useEditor.getState;
  const run = (r: Parameters<ReturnType<typeof st>["run"]>[0]) => st().run(r);
  const fill = useCommit(optValue(p, "fill") ?? "", (v) => run(setOption(st().doc, p.id, "fill", v || null)));
  return (
    <div>
      <ReadonlyBanner reason={p.readonly} />
      <Section title="Path">
        <p className="text-[11px] text-muted">Drag the square handles to move points; round handles are Bézier controls.</p>
        <StrokeFields it={p} />
        <Field label="Fill">
          <Input {...fill} placeholder="none" aria-label="Fill colour" />
        </Field>
      </Section>
      <ObjectActions ids={[p.id]} />
    </div>
  );
}

function ObjectActions({ ids, single }: { ids: Id[]; single?: IRNode }) {
  const st = useEditor.getState;
  const [count, setCount] = useState("3");
  return (
    <Section title="Arrange">
      <div className="flex flex-wrap gap-1">
        <Tip label="Bring to front" shortcut="]">
          <Button size="icon" aria-label="Bring to front" onClick={() => st().run(zOrder(st().doc, ids, "front"))}>
            <ArrowUpToLine className="size-4" />
          </Button>
        </Tip>
        <Tip label="Send to back" shortcut="[">
          <Button size="icon" aria-label="Send to back" onClick={() => st().run(zOrder(st().doc, ids, "back"))}>
            <ArrowDownToLine className="size-4" />
          </Button>
        </Tip>
        <Tip label="Group as scope" shortcut="Ctrl G">
          <Button size="icon" aria-label="Group" onClick={() => st().run(group(st().doc, ids))}>
            <Group className="size-4" />
          </Button>
        </Tip>
        <Tip label="Delete" shortcut="Del">
          <Button size="icon" aria-label="Delete" onClick={() => st().run(deleteItems(st().doc, ids), { select: [] })}>
            <Trash2 className="size-4" />
          </Button>
        </Tip>
      </div>
      {single && !single.readonly && single.src.standalone && (
        <div className="flex items-center gap-1.5 pt-1 text-xs">
          <Rows3 className="size-3.5 text-muted" />
          <span className="text-ink-2">Repeat</span>
          <Input value={count} onChange={(e) => setCount(e.target.value)} className="h-6 w-10" aria-label="Copies" onKeyDown={(e) => e.stopPropagation()} />
          {(["right", "below"] as const).map((dir) => (
            <Button key={dir} size="sm" variant="outline" onClick={() => st().run(repeatAsArray(st().doc, single.id, Math.max(1, Number(count) || 1), dir, 0.5), { ok: `Added ${count} copies` })}>
              {dir === "right" ? "→ row" : "↓ column"}
            </Button>
          ))}
        </div>
      )}
    </Section>
  );
}

function MultiProps({ ids }: { ids: Id[] }) {
  const st = useEditor.getState;
  const al = (m: AlignMode) => st().run(align(st().doc, ids, m), { ok: "Aligned with positioning relationships" });
  const icons: [AlignMode, React.ComponentType<{ className?: string }>, string][] = [
    ["left", AlignStartVertical, "Align left edges"],
    ["center", AlignCenterVertical, "Align centres (vertical stack)"],
    ["right", AlignEndVertical, "Align right edges"],
    ["top", AlignStartHorizontal, "Align top edges"],
    ["middle", AlignCenterHorizontal, "Align middles (row)"],
    ["bottom", AlignEndHorizontal, "Align bottom edges"],
  ];
  return (
    <div>
      <Section title={`${ids.length} selected`}>
        <p className="text-[11px] text-muted">Alignment writes relationships (anchors and positioning), not coordinates.</p>
        <div className="flex flex-wrap gap-1">
          {icons.map(([m, I, label]) => (
            <Tip key={m} label={label}>
              <Button size="icon" aria-label={label} onClick={() => al(m)}>
                <I className="size-4" />
              </Button>
            </Tip>
          ))}
          <Tip label="Distribute horizontally">
            <Button size="icon" aria-label="Distribute horizontally" onClick={() => st().run(distribute(st().doc, ids, "h"))}>
              <StretchHorizontal className="size-4" />
            </Button>
          </Tip>
          <Tip label="Distribute vertically">
            <Button size="icon" aria-label="Distribute vertically" onClick={() => st().run(distribute(st().doc, ids, "v"))}>
              <StretchVertical className="size-4" />
            </Button>
          </Tip>
          <Tip label="Arrange in circle">
            <Button size="icon" aria-label="Arrange in circle" onClick={() => st().run(arrangeInCircle(st().doc, ids), { ok: "Arranged on a circle (polar offsets from a ring coordinate)" })}>
              <CircleDashed className="size-4" />
            </Button>
          </Tip>
        </div>
      </Section>
      <ObjectActions ids={ids} />
    </div>
  );
}
