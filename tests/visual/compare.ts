/**
 * Image comparison for the visual suite.
 *
 * Two numbers per case:
 *  - `tolerant` (asserted): % of ink pixels (in either image, outside text masks)
 *    with no ink pixel of similar colour in the other image within RADIUS px.
 *    At 4 px/pt a radius of 2 px accepts geometric deviations up to 0.5 pt,
 *    which absorbs anti-aliasing and sub-point rounding but flags real errors
 *    (a wrong inner sep, tip size, anchor or colour shows up immediately).
 *  - `strict` (reported only): pixelmatch's mismatch % over the same ink area.
 */
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export const RADIUS = 2;
const COLOR_TOL = 40; // Euclidean RGB distance (0..441), interior pixels
const CHROMA_TOL = 70; // chroma distance, edge (anti-aliased) pixels
const INK = 245; // mean channel value below which a pixel counts as ink

export interface PixelRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function applyMasks(png: PNG, masks: PixelRect[]) {
  for (const m of masks) {
    for (let y = Math.max(0, Math.floor(m.y0)); y < Math.min(png.height, Math.ceil(m.y1)); y++) {
      for (let x = Math.max(0, Math.floor(m.x0)); x < Math.min(png.width, Math.ceil(m.x1)); x++) {
        const i = (y * png.width + x) * 4;
        png.data[i] = png.data[i + 1] = png.data[i + 2] = png.data[i + 3] = 255;
      }
    }
  }
}

function inkOf(png: PNG): Uint8Array {
  const out = new Uint8Array(png.width * png.height);
  for (let i = 0; i < out.length; i++) {
    const r = png.data[i * 4];
    const g = png.data[i * 4 + 1];
    const b = png.data[i * 4 + 2];
    out[i] = (r + g + b) / 3 < INK ? 1 : 0;
  }
  return out;
}

/**
 * Counts ink pixels of `a` with no matching pixel of `b` within RADIUS.
 * Interior pixels (ink with all 8 neighbours ink: fills, thick strokes) must
 * match in full colour, which catches wrong fills (gray!40 vs black). Edge
 * pixels are anti-aliased differently by each renderer, so they only need
 * matching *chroma* (hue/saturation, lightness ignored): a blue edge must
 * still be near a blue edge.
 */
function unmatched(a: PNG, inkA: Uint8Array, b: PNG, inkB: Uint8Array): number {
  const w = a.width;
  const h = a.height;
  let miss = 0;
  const px = (p: PNG, j: number) => [p.data[j * 4], p.data[j * 4 + 1], p.data[j * 4 + 2]];
  const chroma = (c: number[]) => {
    const m = (c[0] + c[1] + c[2]) / 3;
    return [c[0] - m, c[1] - m, c[2] - m];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!inkA[i]) continue;
      // Interior = full 8-neighbourhood is ink (fills, thick strokes); thin anti-aliased lines never qualify.
      const interior = x > 0 && y > 0 && x < w - 1 && y < h - 1 && inkA[i - 1] && inkA[i + 1] && inkA[i - w] && inkA[i + w] && inkA[i - w - 1] && inkA[i - w + 1] && inkA[i + w - 1] && inkA[i + w + 1];
      const ca = px(a, i);
      const cha = chroma(ca);
      let found = false;
      for (let dy = -RADIUS; dy <= RADIUS && !found; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -RADIUS; dx <= RADIUS; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (!inkB[j]) continue;
          const cb = px(b, j);
          const d = interior ? [ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2]] : chroma(cb).map((v, k) => cha[k] - v);
          if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] < (interior ? COLOR_TOL * COLOR_TOL : CHROMA_TOL * CHROMA_TOL)) {
            found = true;
            break;
          }
        }
      }
      if (!found) miss++;
    }
  }
  return miss;
}

/** Darkness (0..1) blurred with a (2k+1)² box filter, separable. */
function blurredDarkness(png: PNG, k: number): Float32Array {
  const w = png.width;
  const h = png.height;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = 1 - (png.data[i * 4] + png.data[i * 4 + 1] + png.data[i * 4 + 2]) / 765;
  const tmp = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let x = -k; x <= k; x++) acc += x >= 0 && x < w ? d[y * w + x] : 0;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc;
      const add = x + k + 1;
      const rem = x - k;
      if (add < w) acc += d[y * w + add];
      if (rem >= 0) acc -= d[y * w + rem];
    }
  }
  const out = new Float32Array(w * h);
  const n = (2 * k + 1) * (2 * k + 1);
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let y = -k; y <= k; y++) acc += y >= 0 && y < h ? tmp[y * w + x] : 0;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc / n;
      const add = y + k + 1;
      const rem = y - k;
      if (add < h) acc += tmp[add * w + x];
      if (rem >= 0) acc -= tmp[rem * w + x];
    }
  }
  return out;
}

/**
 * Density mismatch: |blur(A) − blur(B)| summed over the ink neighbourhood,
 * relative to the total blurred ink. Sub-pixel shifts barely change it, but a
 * thicker line, a different arrow-tip shape or a missing stroke do.
 */
export function densityMismatch(a: PNG, b: PNG, k = 3): { global: number; worstTile: number } {
  const da = blurredDarkness(a, k);
  const db = blurredDarkness(b, k);
  const w = a.width;
  const h = a.height;
  let err = 0;
  let tot = 0;
  for (let i = 0; i < da.length; i++) {
    const m = Math.max(da[i], db[i]);
    if (m < 0.01) continue;
    err += Math.abs(da[i] - db[i]);
    tot += m;
  }
  // Worst local region: a wrong line width or tip shape is local, so averaging
  // over the whole picture would dilute it. Tiles of 32 px (8 pt), stride 16,
  // over a stronger blur (13 px) so sub-pixel anti-aliasing shifts of thin
  // lines don't dominate small tiles, while mass changes (thickness, filled vs
  // open, missing strokes) still do.
  const ta = blurredDarkness(a, 6);
  const tb = blurredDarkness(b, 6);
  const T = 32;
  let worst = 0;
  for (let ty = 0; ty < h; ty += T / 2) {
    for (let tx = 0; tx < w; tx += T / 2) {
      let e = 0;
      let m = 0;
      for (let y = ty; y < Math.min(h, ty + T); y++) {
        for (let x = tx; x < Math.min(w, tx + T); x++) {
          const i = y * w + x;
          e += Math.abs(ta[i] - tb[i]);
          m += Math.max(ta[i], tb[i]);
        }
      }
      // Ignore nearly empty tiles (less ink than ~1/8 of a thin line crossing it).
      if (m < 12) continue;
      worst = Math.max(worst, (e / m) * 100);
    }
  }
  return { global: tot ? (err / tot) * 100 : 0, worstTile: worst };
}

export interface CompareResult {
  density: number;
  worstTile: number;
  tolerant: number;
  strict: number;
  inkTex: number;
  inkAnchor: number;
  missTex: number;
  missAnchor: number;
  diff: PNG;
}

export function compare(tex: PNG, anchor: PNG): CompareResult {
  const w = tex.width;
  const h = tex.height;
  const inkT = inkOf(tex);
  const inkA = inkOf(anchor);
  const missTex = unmatched(tex, inkT, anchor, inkA);
  const missAnchor = unmatched(anchor, inkA, tex, inkT);
  let nT = 0;
  let nA = 0;
  let union = 0;
  for (let i = 0; i < inkT.length; i++) {
    nT += inkT[i];
    nA += inkA[i];
    union += inkT[i] | inkA[i];
  }
  const diff = new PNG({ width: w, height: h });
  const strictPx = pixelmatch(tex.data, anchor.data, diff.data, w, h, { threshold: 0.1, includeAA: false });
  const tolerant = nT + nA ? ((missTex + missAnchor) / (nT + nA)) * 100 : 0;
  const strict = union ? (strictPx / union) * 100 : 0;
  const dens = densityMismatch(tex, anchor);
  return { density: dens.global, worstTile: dens.worstTile, tolerant, strict, inkTex: nT, inkAnchor: nA, missTex, missAnchor, diff };
}
