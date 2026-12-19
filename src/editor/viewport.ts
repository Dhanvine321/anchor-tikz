/** Canvas viewport helpers shared by the canvas, shortcuts and top bar. */
import { useEditor } from "./store";

export const viewport = { w: 800, h: 600 };

/**
 * Frames the diagram. `auto` is for fits nobody asked for (opening a diagram):
 * on a normal-sized screen it won't zoom out past where text stays readable,
 * so one very long label doesn't shrink everything. The Fit button fits all.
 */
export function fitView(padding = 48, auto = false) {
  const s = useEditor.getState();
  const b = s.doc.scene.bbox;
  const bw = Math.max(b.maxX - b.minX, 40);
  const bh = Math.max(b.maxY - b.minY, 40);
  const floor = auto && viewport.w >= 700 ? 1 : 0.3;
  const zoom = Math.min(4, Math.max(floor, Math.min((viewport.w - 2 * padding) / bw, (viewport.h - 2 * padding) / bh)));
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  s.setView({ zoom, panX: viewport.w / 2 - cx * zoom, panY: viewport.h / 2 + cy * zoom });
}

export function zoomBy(factor: number) {
  const s = useEditor.getState();
  const { zoom, panX, panY } = s.view;
  const nz = Math.min(12, Math.max(0.2, zoom * factor));
  const mx = viewport.w / 2;
  const my = viewport.h / 2;
  s.setView({ zoom: nz, panX: mx - ((mx - panX) * nz) / zoom, panY: my - ((my - panY) * nz) / zoom });
}
