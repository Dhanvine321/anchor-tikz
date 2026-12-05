/**
 * Parametric MLP component (SPEC §5). The generated code is ordinary TikZ
 * wrapped in marker comments that carry the parameters as JSON:
 *
 *   % anchor:component mlp {"layers":[3,4,4,2],...}
 *   \begin{scope}[...] ... \end{scope}
 *   % anchor:end
 *
 * It compiles anywhere; Anchor uses the markers to re-open the form
 * (ARCHITECTURE §8.1). Neurons are named n<layer>-<i> so other code can
 * connect to them.
 */

export interface MlpParams {
  /** Neurons per layer, input first, e.g. [3, 4, 4, 2]. */
  layers: number[];
  /** Horizontal distance between layers (cm). */
  spacing: number;
  /** Vertical distance between neurons (cm). */
  nodeGap: number;
  /** Draw a bias node above every non-output layer. */
  bias: boolean;
  /** Layer captions and x_i / ŷ_i labels on input/output neurons. */
  labels: boolean;
  /** Neuron fill (xcolor expression). */
  color: string;
  /** Optional shift of the whole network (cm). */
  origin?: [number, number];
}

export const DEFAULT_MLP: MlpParams = {
  layers: [3, 4, 4, 2],
  spacing: 2.5,
  nodeGap: 1,
  bias: false,
  labels: true,
  color: "blue!15",
};

const MARKER = /^[ \t]*% anchor:component ([A-Za-z][\w-]*) (\{.*\})[ \t]*$/;
const END = /^[ \t]*% anchor:end[ \t]*$/;

/** `{1,...,k}`; a single value is written `{1}` (clearer, and avoids `{1,...,1}`). */
function range(k: number): string {
  return k === 1 ? "{1}" : `{1,...,${k}}`;
}

/** Rounds to ≤ 2 decimals and trims zeros (house style). */
function n(x: number): string {
  const v = Number(x.toFixed(2));
  return Object.is(v, -0) ? "0" : String(v);
}

export function normalizeMlp(p: Partial<MlpParams>): MlpParams {
  const layers = (p.layers ?? DEFAULT_MLP.layers).map((k) => Math.max(1, Math.min(32, Math.round(k)))).slice(0, 12);
  return {
    layers: layers.length ? layers : DEFAULT_MLP.layers,
    spacing: clamp(p.spacing ?? DEFAULT_MLP.spacing, 0.5, 10),
    nodeGap: clamp(p.nodeGap ?? DEFAULT_MLP.nodeGap, 0.3, 5),
    bias: p.bias ?? DEFAULT_MLP.bias,
    labels: p.labels ?? DEFAULT_MLP.labels,
    color: (p.color ?? DEFAULT_MLP.color).replace(/[^A-Za-z0-9!.]/g, "") || DEFAULT_MLP.color,
    ...(p.origin ? { origin: p.origin } : {}),
  };
}

function clamp(x: number, lo: number, hi: number): number {
  return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : lo;
}

function layerName(l: number, count: number): string {
  if (l === 0) return "Input layer";
  if (l === count - 1) return "Output layer";
  return count > 3 ? `Hidden layer ${l}` : "Hidden layer";
}

export function generateMlp(params: Partial<MlpParams>, indent = "  "): string {
  const p = normalizeMlp(params);
  const I = indent;
  const L = p.layers.length;
  const g = p.nodeGap;
  const tallest = Math.max(...p.layers);
  const top = ((tallest - 1) / 2) * g; // y of the highest neuron of the tallest layer
  const scopeOpts = [
    `mlp neuron/.style={circle, draw, fill=${p.color}, minimum size=0.8cm, inner sep=0pt}`,
    "mlp bias/.style={mlp neuron, fill=gray!15}",
    "mlp edge/.style={-{Stealth[length=1.5mm]}, gray}",
    "mlp label/.style={font=\\small, text=gray}",
  ];
  if (p.origin) scopeOpts.push(`shift={(${n(p.origin[0])},${n(p.origin[1])})}`);

  const lines: string[] = [];
  lines.push(`% anchor:component mlp ${JSON.stringify(p)}`);
  lines.push(`\\begin{scope}[`);
  scopeOpts.forEach((o, i) => lines.push(`${I}${I}${o}${i < scopeOpts.length - 1 ? "," : "]"}`));

  lines.push(`${I}% Neurons: n<layer>-<i>, each layer centred vertically.`);
  p.layers.forEach((count, l) => {
    const x = n(l * p.spacing);
    const c = n(((count + 1) / 2) * g);
    const y = `{${c}-\\i*${n(g)}}`;
    const text = p.labels && l === 0 ? "$x_{\\i}$" : p.labels && l === L - 1 && L > 1 ? "$\\hat{y}_{\\i}$" : "";
    lines.push(`${I}\\foreach \\i in ${range(count)}`);
    lines.push(`${I}${I}\\node[mlp neuron] (n${l + 1}-\\i) at (${x},${y}) {${text}};`);
  });

  if (p.bias) {
    lines.push(`${I}% Bias units feed every neuron of the next layer.`);
    for (let l = 0; l < L - 1; l++) {
      lines.push(`${I}\\node[mlp bias] (b${l + 1}) at (${n(l * p.spacing)},${n(top + g)}) {$1$};`);
    }
  }

  if (L > 1) lines.push(`${I}% Fully connected weights.`);
  for (let l = 0; l < L - 1; l++) {
    lines.push(`${I}\\foreach \\i in ${range(p.layers[l])}`);
    lines.push(`${I}${I}\\foreach \\j in ${range(p.layers[l + 1])}`);
    lines.push(`${I}${I}${I}\\draw[mlp edge] (n${l + 1}-\\i) -- (n${l + 2}-\\j);`);
    if (p.bias) {
      lines.push(`${I}\\foreach \\j in ${range(p.layers[l + 1])}`);
      lines.push(`${I}${I}\\draw[mlp edge, dashed] (b${l + 1}) -- (n${l + 2}-\\j);`);
    }
  }

  if (p.labels) {
    lines.push(`${I}% Layer captions.`);
    const captionY = n(top + g * (p.bias ? 1.9 : 1));
    p.layers.forEach((_, l) => {
      lines.push(`${I}\\node[mlp label] at (${n(l * p.spacing)},${captionY}) {${layerName(l, L)}};`);
    });
  }
  lines.push(`\\end{scope}`);
  lines.push(`% anchor:end`);
  return lines.join("\n");
}

export interface ComponentBlock {
  kind: string;
  params: unknown;
  /** From the start of the marker line to the end of the `% anchor:end` line. */
  range: { from: number; to: number };
}

/** Finds `% anchor:component … % anchor:end` blocks. `offset` is added to ranges. */
export function parseComponent(source: string, offset = 0): ComponentBlock[] {
  const out: ComponentBlock[] = [];
  let pos = 0;
  let open: { kind: string; params: unknown; from: number } | null = null;
  while (pos <= source.length) {
    const nl = source.indexOf("\n", pos);
    const lineEnd = nl < 0 ? source.length : nl;
    const line = source.slice(pos, lineEnd).replace(/\r$/, "");
    const m = MARKER.exec(line);
    if (m) {
      let params: unknown = null;
      try {
        params = JSON.parse(m[2]);
      } catch {
        params = null;
      }
      open = params === null ? null : { kind: m[1], params, from: pos };
    } else if (open && END.test(line)) {
      const to = source[lineEnd - 1] === "\r" ? lineEnd - 1 : lineEnd;
      out.push({ kind: open.kind, params: open.params, range: { from: open.from + offset, to: to + offset } });
      open = null;
    }
    if (nl < 0) break;
    pos = nl + 1;
  }
  return out;
}
