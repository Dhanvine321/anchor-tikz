/**
 * The Scene: fully resolved, absolute geometry in TeX points (y axis up, as in
 * TikZ). The canvas renders it; ops read it to turn pointer positions back
 * into relationships.
 */
import type { Id } from "../ir";
import type { RenderStyle, TipSpec } from "./style";

export interface Pt {
  x: number;
  y: number;
}

export type ShapeKind = "rectangle" | "circle" | "ellipse" | "diamond" | "coordinate" | "trapezium";

export interface SceneNode {
  kind: "node";
  id: Id;
  /** The IR node this belongs to (labels from `label=` point at their parent). */
  ownerId: Id;
  center: Pt;
  shape: ShapeKind;
  /** Half extents of the drawn border (inner sep included, outer sep excluded). */
  hw: number;
  hh: number;
  /** Trapezium: half width of its body and how far each side slants out at the bottom (negative: at the top). */
  trapezium?: { w: number; left: number; right: number };
  outerSep: number;
  rotate: number;
  style: RenderStyle;
  text: string;
  textBox: { width: number; height: number; depth: number };
  isLabel: boolean;
  readonly?: string;
}

export type PathCmd =
  | { op: "M"; p: Pt }
  | { op: "L"; p: Pt }
  | { op: "C"; c1: Pt; c2: Pt; p: Pt }
  | { op: "Z" };

export interface SceneTip {
  at: Pt;
  /** Direction the tip points (radians). */
  angle: number;
  spec: TipSpec;
  lineWidth: number;
}

export interface ScenePath {
  kind: "path";
  id: Id;
  ownerId: Id;
  cmds: PathCmd[];
  style: RenderStyle;
  tips: SceneTip[];
  readonly?: string;
}

export type SceneItem = SceneNode | ScenePath;

export interface Scene {
  items: SceneItem[];
  nodes: Map<Id, SceneNode>;
  /** All scene paths belonging to an IR item (edges/paths). */
  paths: Map<Id, ScenePath[]>;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
  /** node distance in effect at picture level [vertical, horizontal]. */
  nodeDistance: [number, number];
}

export interface TextMetrics {
  width: number;
  height: number;
  depth: number;
}

export interface TextMeasurer {
  measure(text: string, style: { fontSize: number; bold: boolean; italic: boolean; family: string; textWidth?: number }): TextMetrics;
}
