// GENERATED FILE — do not edit by hand.
// Source: src/templates/<id>/template.tikz + meta.json. Regenerate with: node scripts/build-templates.mjs
import type { TemplateRecord } from "./types";

export const TEMPLATES: Record<string, TemplateRecord> = {
  "attention-heatmap": {
    "meta": {
      "id": "attention-heatmap",
      "title": "Attention heat map",
      "category": "Neural networks",
      "description": "A 4x4 attention matrix with token labels, generated with \\foreach.",
      "tags": [
        "neural network",
        "attention",
        "heat map"
      ]
    },
    "source": "% Self-attention weights as a heat map (rows = queries, columns = keys).\n% Libraries: positioning\n\\tikzset{\n  cell/.style={draw=white, minimum size=0.8cm, inner sep=0pt},\n  token/.style={font=\\small}\n}\n\\begin{tikzpicture}\n  % Each entry is row/column/intensity (percent of blue).\n  \\foreach \\i/\\j/\\w in {\n      1/1/70, 1/2/15, 1/3/10, 1/4/5,\n      2/1/20, 2/2/55, 2/3/15, 2/4/10,\n      3/1/5,  3/2/35, 3/3/50, 3/4/10,\n      4/1/5,  4/2/10, 4/3/25, 4/4/60}\n    \\node[cell, fill=blue!\\w] (c\\i\\j) at (\\j*0.8, -\\i*0.8) {};\n\n  % Key tokens across the top, query tokens down the left.\n  \\foreach \\j/\\t in {1/The, 2/cat, 3/sat, 4/down}\n    \\node[token, rotate=45, anchor=south west] at (\\j*0.8-0.2, -0.3) {\\t};\n  \\foreach \\i/\\t in {1/The, 2/cat, 3/sat, 4/down}\n    \\node[token, anchor=east] at (0.3, -\\i*0.8) {\\t};\n\n  \\node[font=\\small, text=gray] (caption) at (2, -4.1) {softmax$(QK^\\top / \\sqrt{d_k})$};\n\\end{tikzpicture}\n"
  },
  "autoencoder": {
    "meta": {
      "id": "autoencoder",
      "title": "Autoencoder",
      "category": "Neural networks",
      "description": "Encoder and decoder stacks around a bottleneck code.",
      "tags": [
        "neural network",
        "autoencoder",
        "vae"
      ]
    },
    "source": "% Autoencoder: layer heights shrink towards the code z and grow back.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  layer/.style={draw, rounded corners=2pt, minimum width=0.7cm},\n  enc/.style={layer, fill=blue!15},\n  dec/.style={layer, fill=orange!20},\n  code/.style={layer, fill=red!25, minimum height=1cm},\n  flow/.style={-{Stealth[length=2mm]}},\n  caption/.style={font=\\small, text=gray}\n}\n\\begin{tikzpicture}[node distance=0.9cm]\n  \\node[enc, minimum height=4cm] (x) {};\n  \\node[enc, right=of x, minimum height=3cm] (e1) {};\n  \\node[enc, right=of e1, minimum height=2cm] (e2) {};\n  \\node[code, right=of e2] (z) {};\n  \\node[dec, right=of z, minimum height=2cm] (d1) {};\n  \\node[dec, right=of d1, minimum height=3cm] (d2) {};\n  \\node[dec, right=of d2, minimum height=4cm] (xhat) {};\n\n  \\draw[flow] (x) -- (e1);\n  \\draw[flow] (e1) -- (e2);\n  \\draw[flow] (e2) -- (z);\n  \\draw[flow] (z) -- (d1);\n  \\draw[flow] (d1) -- (d2);\n  \\draw[flow] (d2) -- (xhat);\n\n  \\node[below=0.2cm of x] (xlab) {$x$};\n  \\node[below=0.2cm of z] (zlab) {$z$};\n  \\node[below=0.2cm of xhat] (xhatlab) {$\\hat{x}$};\n  \\node[caption, above=0.3cm of e1] (enccap) {Encoder $q_\\phi(z \\mid x)$};\n  \\node[caption, above=0.3cm of d2] (deccap) {Decoder $p_\\theta(x \\mid z)$};\n\\end{tikzpicture}\n"
  },
  "block-feedback": {
    "meta": {
      "id": "block-feedback",
      "title": "Feedback loop",
      "category": "General",
      "description": "Block diagram of a control loop with a summing junction.",
      "tags": [
        "block diagram",
        "control",
        "feedback"
      ]
    },
    "source": "% Closed-loop control system with negative feedback.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  block/.style={draw, fill=blue!10, minimum width=2cm, minimum height=1cm},\n  sum/.style={circle, draw, minimum size=0.6cm, inner sep=0pt},\n  signal/.style={-{Stealth[length=2mm]}}\n}\n\\begin{tikzpicture}[node distance=1.2cm]\n  \\coordinate (input);\n  \\node[sum, right=1.5cm of input] (sum) {$\\Sigma$};\n  \\node[block, right=of sum] (controller) {Controller};\n  \\node[block, right=of controller] (plant) {Plant};\n  \\coordinate[right=1cm of plant] (branch);\n  \\coordinate[right=1.2cm of branch] (output);\n  \\node[block, below=of controller, xshift=1.6cm] (sensor) {Sensor};\n\n  \\draw[signal] (input) -- node[above] {$r(t)$} (sum);\n  \\draw[signal] (sum) -- node[above] {$e(t)$} (controller);\n  \\draw[signal] (controller) -- node[above] {$u(t)$} (plant);\n  \\draw (plant) -- (branch);\n  \\draw[signal] (branch) -- node[above] {$y(t)$} (output);\n  % Feedback path: down from the branch point, back to the summing junction.\n  \\draw[signal] (branch) |- (sensor);\n  \\draw[signal] (sensor) -| node[pos=0.9, left] {$-$} (sum);\n\\end{tikzpicture}\n"
  },
  "circuit": {
    "meta": {
      "id": "circuit",
      "title": "Simple circuit",
      "category": "Physics",
      "description": "A source with two resistors in series, drawn in plain TikZ.",
      "tags": [
        "physics",
        "circuit",
        "electronics"
      ]
    },
    "source": "% Series circuit with a source and two resistors (IEC style boxes).\n% Plain TikZ; CircuiTikZ support is planned.\n% Libraries: positioning\n\\tikzset{\n  source/.style={circle, draw, thick, minimum size=1cm},\n  resistor/.style={draw, thick, minimum width=1.2cm, minimum height=0.4cm, fill=white},\n  vresistor/.style={resistor, minimum width=0.4cm, minimum height=1.2cm},\n  wire/.style={thick}\n}\n\\begin{tikzpicture}[node distance=1.5cm]\n  \\node[source] (V) {$V$};\n  \\node[resistor, above right=1.5cm and 1.2cm of V, label=above:{$R_1$}] (R1) {};\n  \\node[vresistor, below right=1.5cm and 1.2cm of R1, label=right:{$R_2$}] (R2) {};\n  \\coordinate[below=1cm of V] (gnd);\n\n  \\draw[wire] (V.north) |- (R1.west);\n  \\draw[wire] (R1.east) -| (R2.north);\n  \\draw[wire] (V.south) -- (gnd);\n  \\draw[wire] (gnd) -| (R2.south);\n\\end{tikzpicture}\n"
  },
  "cnn": {
    "meta": {
      "id": "cnn",
      "title": "CNN block",
      "category": "Neural networks",
      "description": "Convolution and pooling stages with tensor-shape labels.",
      "tags": [
        "neural network",
        "convolution",
        "cnn"
      ]
    },
    "source": "% CNN block: conv -> pool -> conv -> pool -> dense -> softmax,\n% with tensor shapes under every stage.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  stage/.style={draw, rounded corners=2pt, minimum width=1.6cm, align=center, font=\\small},\n  conv/.style={stage, fill=blue!15, minimum height=2.6cm},\n  pool/.style={stage, fill=orange!20, minimum height=1.8cm},\n  dense/.style={stage, fill=green!20, minimum height=1.2cm},\n  flow/.style={-{Stealth[length=2mm]}, thick}\n}\n\\begin{tikzpicture}[node distance=0.8cm]\n  \\node[stage, minimum height=3cm, fill=gray!10, label=below:{$32\\times32\\times3$}] (img) {Image};\n  \\node[conv, right=of img, label=below:{$32\\times32\\times16$}] (conv1) {Conv\\\\$3\\times3$};\n  \\node[pool, right=of conv1, label=below:{$16\\times16\\times16$}] (pool1) {Max\\\\pool};\n  \\node[conv, right=of pool1, minimum height=2cm, label=below:{$16\\times16\\times32$}] (conv2) {Conv\\\\$3\\times3$};\n  \\node[pool, right=of conv2, minimum height=1.4cm, label=below:{$8\\times8\\times32$}] (pool2) {Max\\\\pool};\n  \\node[dense, right=of pool2, label=below:{$128$}] (fc) {Dense};\n  \\node[dense, right=of fc, fill=red!15, label=below:{$10$}] (softmax) {Softmax};\n\n  \\draw[flow] (img) -- (conv1);\n  \\draw[flow] (conv1) -- (pool1);\n  \\draw[flow] (pool1) -- (conv2);\n  \\draw[flow] (conv2) -- (pool2);\n  \\draw[flow] (pool2) -- (fc);\n  \\draw[flow] (fc) -- (softmax);\n\\end{tikzpicture}\n"
  },
  "commutative-square": {
    "meta": {
      "id": "commutative-square",
      "title": "Commutative square",
      "category": "Maths",
      "description": "Four objects and four morphisms in plain TikZ (tikz-cd export is planned).",
      "tags": [
        "category theory",
        "commutative diagram",
        "maths"
      ]
    },
    "source": "% Commutative square: g o f = k o h.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  object/.style={inner sep=4pt},\n  morphism/.style={-{Stealth[length=2mm]}},\n  arrow label/.style={font=\\small}\n}\n\\begin{tikzpicture}[node distance=2.2cm, on grid]\n  \\node[object] (A) {$A$};\n  \\node[object, right=2.8cm of A] (B) {$B$};\n  \\node[object, below=of A] (C) {$C$};\n  \\node[object, below=of B] (D) {$D$};\n\n  \\draw[morphism] (A) -- node[arrow label, above] {$f$} (B);\n  \\draw[morphism] (A) -- node[arrow label, left] {$h$} (C);\n  \\draw[morphism] (B) -- node[arrow label, right] {$g$} (D);\n  \\draw[morphism] (C) -- node[arrow label, below] {$k$} (D);\n\\end{tikzpicture}\n"
  },
  "commutative-triangle": {
    "meta": {
      "id": "commutative-triangle",
      "title": "Commutative triangle",
      "category": "Maths",
      "description": "A universal-property style triangle with a dashed unique arrow.",
      "tags": [
        "category theory",
        "commutative diagram",
        "maths"
      ]
    },
    "source": "% Commutative triangle: the factorisation h = g o f.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  object/.style={inner sep=4pt},\n  morphism/.style={-{Stealth[length=2mm]}},\n  dashed morphism/.style={morphism, dashed}\n}\n\\begin{tikzpicture}[on grid]\n  \\node[object] (X) {$X$};\n  \\node[object, right=3cm of X] (Y) {$Y$};\n  \\node[object, below right=2cm and 1.5cm of X] (Z) {$Z$};\n\n  \\draw[morphism] (X) -- node[above] {$h$} (Y);\n  \\draw[morphism] (X) -- node[below left] {$f$} (Z);\n  \\draw[dashed morphism] (Z) -- node[below right] {$\\exists!\\, g$} (Y);\n\\end{tikzpicture}\n"
  },
  "flowchart": {
    "meta": {
      "id": "flowchart",
      "title": "Flowchart",
      "category": "General",
      "description": "Start, input, process, decision and a feedback loop.",
      "tags": [
        "flowchart",
        "algorithm",
        "process"
      ],
      "notes": "The trapezium input shape is drawn as a rectangle on Anchor's canvas; it compiles as a trapezium."
    },
    "source": "% Classic flowchart with a decision and a loop back.\n% Libraries: positioning, arrows.meta, shapes.geometric\n\\tikzset{\n  terminal/.style={draw, rounded corners=3mm, fill=red!15, minimum width=2.6cm, minimum height=0.8cm},\n  process/.style={draw, fill=blue!10, minimum width=2.6cm, minimum height=0.8cm},\n  decision/.style={draw, diamond, aspect=2, fill=green!15, inner sep=1pt},\n  io/.style={draw, trapezium, trapezium left angle=70, trapezium right angle=110, fill=orange!15, minimum height=0.8cm},\n  flow/.style={-{Stealth[length=2mm]}}\n}\n\\begin{tikzpicture}[node distance=0.9cm]\n  \\node[terminal] (start) {Start};\n  \\node[io, below=of start] (read) {Read data};\n  \\node[process, below=of read] (train) {Train model};\n  \\node[decision, below=of train] (good) {Loss $<\\varepsilon$?};\n  \\node[process, right=1.5cm of good] (tune) {Tune learning rate};\n  \\node[terminal, below=of good] (stop) {Stop};\n\n  \\draw[flow] (start) -- (read);\n  \\draw[flow] (read) -- (train);\n  \\draw[flow] (train) -- (good);\n  \\draw[flow] (good) -- node[right] {yes} (stop);\n  \\draw[flow] (good) -- node[above] {no} (tune);\n  \\draw[flow] (tune) |- (train);\n\\end{tikzpicture}\n"
  },
  "free-body": {
    "meta": {
      "id": "free-body",
      "title": "Free-body diagram",
      "category": "Physics",
      "description": "A block on a rough floor with weight, normal, applied and friction forces.",
      "tags": [
        "physics",
        "forces",
        "mechanics"
      ]
    },
    "source": "% Free-body diagram: a block pushed along a rough floor.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  body/.style={draw, thick, fill=blue!10, minimum width=2cm, minimum height=1.2cm},\n  force/.style={-{Stealth[length=3mm]}, very thick, red!70!black},\n  ground/.style={thick}\n}\n\\begin{tikzpicture}\n  \\node[body] (m) {$m$};\n\n  % Floor with hatching underneath.\n  \\draw[ground] (-2.5,-0.6) -- (2.5,-0.6);\n  % No hatch stroke at x=0, where the weight arrow passes through.\n  \\foreach \\x in {-2.4,-2,-1.6,-1.2,-0.8,-0.4,0.4,0.8,1.2,1.6,2,2.4}\n    \\draw (\\x,-0.6) -- (\\x-0.2,-0.85);\n\n  % Forces start at the block's anchors so they follow it when it moves.\n  \\draw[force] (m.center) -- ++(0,-1.8) node[below] {$m\\vec{g}$};\n  \\draw[force] (m.north) -- ++(0,1.2) node[above] {$\\vec{N}$};\n  \\draw[force] (m.east) -- ++(1.6,0) node[right] {$\\vec{F}$};\n  \\draw[force] (m.south west) -- ++(-1.2,0) node[left] {$\\vec{f}_k$};\n\\end{tikzpicture}\n"
  },
  "function-axes": {
    "meta": {
      "id": "function-axes",
      "title": "Function on axes",
      "category": "Maths",
      "description": "Coordinate axes, a parabola and labelled points.",
      "tags": [
        "function",
        "axes",
        "plot"
      ]
    },
    "source": "% Axes with the parabola y = x^2 / 2 and two labelled points.\n% The curve is an exact quadratic written as a cubic Bezier.\n% Libraries: arrows.meta\n\\tikzset{\n  axis/.style={-{Stealth[length=2mm]}},\n  curve/.style={thick, blue},\n  point/.style={circle, fill=red, minimum size=4pt, inner sep=0pt}\n}\n\\begin{tikzpicture}\n  \\draw[axis] (-2.5,0) -- (2.5,0) node[right] {$x$};\n  \\draw[axis] (0,-0.5) -- (0,2.5) node[above] {$y$};\n  \\foreach \\x in {-2,-1,1,2}\n    \\draw (\\x,0.08) -- (\\x,-0.08) node[below] {\\small $\\x$};\n\n  \\draw[curve] (-2,2) .. controls (-0.67,-0.67) and (0.67,-0.67) .. (2,2);\n  \\node[blue, right] (eq) at (2,2) {$y = \\tfrac{1}{2}x^2$};\n\n  \\node[point, label=above left:{$P$}] (P) at (-1,0.5) {};\n  \\node[point, label=above left:{$Q$}] (Q) at (1.5,1.13) {};\n  \\draw[dashed, gray] (P) -- (Q);\n\\end{tikzpicture}\n"
  },
  "mlp": {
    "meta": {
      "id": "mlp",
      "title": "MLP",
      "category": "Neural networks",
      "description": "Fully connected 3-4-4-2 network drawn with \\foreach.",
      "tags": [
        "neural network",
        "perceptron",
        "foreach"
      ]
    },
    "source": "% Multilayer perceptron 3-4-4-2.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  neuron/.style={circle, draw, fill=white, minimum size=0.8cm, inner sep=0pt},\n  input/.style={neuron, fill=blue!15},\n  hidden/.style={neuron, fill=orange!20},\n  output/.style={neuron, fill=green!20},\n  weight/.style={-{Stealth[length=2mm]}, gray},\n  layer label/.style={font=\\small, text=gray}\n}\n\\begin{tikzpicture}[node distance=2.5cm]\n  % Layers are 2.5cm apart; neurons 1cm apart, centred on y = 0.\n  \\foreach \\i in {1,...,3}\n    \\node[input] (in-\\i) at (0, {2-\\i}) {$x_{\\i}$};\n  \\foreach \\i in {1,...,4}\n    \\node[hidden] (ha-\\i) at (2.5, {2.5-\\i}) {};\n  \\foreach \\i in {1,...,4}\n    \\node[hidden] (hb-\\i) at (5, {2.5-\\i}) {};\n  \\foreach \\i in {1,...,2}\n    \\node[output] (out-\\i) at (7.5, {1.5-\\i}) {$y_{\\i}$};\n\n  % Fully connected weights between consecutive layers.\n  \\foreach \\i in {1,...,3}\n    \\foreach \\j in {1,...,4}\n      \\draw[weight] (in-\\i) -- (ha-\\j);\n  \\foreach \\i in {1,...,4}\n    \\foreach \\j in {1,...,4}\n      \\draw[weight] (ha-\\i) -- (hb-\\j);\n  \\foreach \\i in {1,...,4}\n    \\foreach \\j in {1,...,2}\n      \\draw[weight] (hb-\\i) -- (out-\\j);\n\n  % Layer captions sit above the top neuron of each layer.\n  \\node[layer label, above=0.3cm of ha-1] {Hidden layer 1};\n  \\node[layer label, above=0.3cm of hb-1] {Hidden layer 2};\n  \\node[layer label, above=0.8cm of in-1] {Input layer};\n  \\node[layer label, above=1.3cm of out-1] {Output layer};\n\\end{tikzpicture}\n"
  },
  "ray-diagram": {
    "meta": {
      "id": "ray-diagram",
      "title": "Lens ray diagram",
      "category": "Physics",
      "description": "Three principal rays through a thin converging lens.",
      "tags": [
        "physics",
        "optics",
        "lens"
      ]
    },
    "source": "% Thin converging lens, f = 1.5, object at u = 3: real, inverted image at v = 3.\n% Libraries: arrows.meta\n\\tikzset{\n  axis/.style={thin, gray},\n  lens/.style={{Stealth[length=2.5mm]}-{Stealth[length=2.5mm]}, thick, blue},\n  object/.style={-{Stealth[length=2mm]}, very thick},\n  image/.style={object, dashed},\n  ray/.style={red!70!black},\n  focus/.style={circle, fill=black, minimum size=3pt, inner sep=0pt}\n}\n\\begin{tikzpicture}\n  \\draw[axis] (-4,0) -- (4,0);\n  \\draw[lens] (0,-1.8) -- (0,1.8);\n\n  \\node[focus, label=below:{$F$}] (F) at (-1.5,0) {};\n  \\node[focus, label=below:{$F'$}] (F2) at (1.5,0) {};\n\n  \\coordinate (obj) at (-3,1);\n  \\coordinate (img) at (3,-1);\n  \\draw[object] (-3,0) -- (obj) node[above] {object};\n  \\draw[image] (3,0) -- (img) node[below] {image};\n\n  % 1: parallel to the axis, then through F'.\n  \\draw[ray] (obj) -- (0,1) -- (img);\n  % 2: through the optical centre, undeviated.\n  \\draw[ray] (obj) -- (0,0) -- (img);\n  % 3: through F, then parallel to the axis.\n  \\draw[ray] (obj) -- (0,-1) -- (img);\n\\end{tikzpicture}\n"
  },
  "rnn": {
    "meta": {
      "id": "rnn",
      "title": "Unrolled RNN",
      "category": "Neural networks",
      "description": "A recurrent cell unrolled over time with shared weights U, V, W.",
      "tags": [
        "neural network",
        "rnn",
        "sequence"
      ]
    },
    "source": "% Recurrent network unrolled over three time steps.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  cell/.style={draw, rounded corners=3pt, fill=blue!15, minimum width=1.4cm, minimum height=1cm},\n  io/.style={circle, draw, minimum size=0.9cm, inner sep=0pt},\n  flow/.style={-{Stealth[length=2mm]}}\n}\n\\begin{tikzpicture}[node distance=1.2cm]\n  \\node[cell] (h1) {$h_{t-1}$};\n  \\node[cell, right=1.5cm of h1] (h2) {$h_t$};\n  \\node[cell, right=1.5cm of h2] (h3) {$h_{t+1}$};\n\n  \\node[io, fill=green!20, below=of h1] (x1) {$x_{t-1}$};\n  \\node[io, fill=green!20, below=of h2] (x2) {$x_t$};\n  \\node[io, fill=green!20, below=of h3] (x3) {$x_{t+1}$};\n\n  \\node[io, fill=orange!20, above=of h1] (y1) {$y_{t-1}$};\n  \\node[io, fill=orange!20, above=of h2] (y2) {$y_t$};\n  \\node[io, fill=orange!20, above=of h3] (y3) {$y_{t+1}$};\n\n  \\node[left=1.2cm of h1] (start) {$\\cdots$};\n  \\node[right=1.2cm of h3] (end) {$\\cdots$};\n\n  % Inputs, outputs and the recurrent state W_hh.\n  \\draw[flow] (x1) -- node[right] {$U$} (h1);\n  \\draw[flow] (x2) -- node[right] {$U$} (h2);\n  \\draw[flow] (x3) -- node[right] {$U$} (h3);\n  \\draw[flow] (h1) -- node[right] {$V$} (y1);\n  \\draw[flow] (h2) -- node[right] {$V$} (y2);\n  \\draw[flow] (h3) -- node[right] {$V$} (y3);\n  \\draw[flow] (start) -- (h1);\n  \\draw[flow] (h1) -- node[above] {$W$} (h2);\n  \\draw[flow] (h2) -- node[above] {$W$} (h3);\n  \\draw[flow] (h3) -- (end);\n\\end{tikzpicture}\n"
  },
  "state-machine": {
    "meta": {
      "id": "state-machine",
      "title": "State machine",
      "category": "General",
      "description": "A deterministic finite automaton with an accepting state and self loops.",
      "tags": [
        "automaton",
        "state machine",
        "graph"
      ]
    },
    "source": "% Finite automaton accepting binary strings that end in 01.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  state/.style={circle, draw, minimum size=1cm, inner sep=0pt, fill=blue!10},\n  accepting/.style={state, double, fill=green!15},\n  transition/.style={-{Stealth[length=2mm]}}\n}\n\\begin{tikzpicture}[node distance=2.4cm]\n  \\node[state] (q0) {$q_0$};\n  \\node[state, right=of q0] (q1) {$q_1$};\n  \\node[accepting, right=of q1] (q2) {$q_2$};\n  \\node[left=1cm of q0] (start) {start};\n\n  \\draw[transition] (start) -- (q0);\n  \\draw[transition] (q0) to[bend left] node[above] {0} (q1);\n  \\draw[transition] (q1) to[bend left] node[above] {1} (q2);\n  \\draw[transition] (q2) to[bend left=40] node[below] {0} (q1);\n  \\draw[transition] (q2) to[bend left=50] node[below] {1} (q0);\n  % Self loops, written with out/in angles so they stay editable.\n  \\draw[transition] (q0) to[out=110, in=70, looseness=6] node[above] {1} (q0);\n  \\draw[transition] (q1) to[out=110, in=70, looseness=6] node[above] {0} (q1);\n\\end{tikzpicture}\n"
  },
  "timeline": {
    "meta": {
      "id": "timeline",
      "title": "Timeline",
      "category": "General",
      "description": "Dated events above a horizontal axis.",
      "tags": [
        "timeline",
        "history"
      ]
    },
    "source": "% Milestones of neural networks on a horizontal timeline.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  axis/.style={-{Stealth[length=2.5mm]}, thick},\n  tick/.style={circle, fill=black, minimum size=4pt, inner sep=0pt},\n  year/.style={font=\\small\\bfseries},\n  event/.style={draw, rounded corners=2pt, fill=blue!8, font=\\small, align=center, text width=2cm}\n}\n\\begin{tikzpicture}[node distance=0.5cm]\n  \\draw[axis] (0,0) -- (13,0);\n\n  \\node[tick] (t1) at (0.8,0) {};\n  \\node[tick] (t2) at (3,0) {};\n  \\node[tick] (t3) at (5.2,0) {};\n  \\node[tick] (t4) at (7.4,0) {};\n  \\node[tick] (t5) at (9.6,0) {};\n  \\node[tick] (t6) at (11.8,0) {};\n\n  \\node[year, below=of t1] (y1) {1943};\n  \\node[year, below=of t2] (y2) {1958};\n  \\node[year, below=of t3] (y3) {1986};\n  \\node[year, below=of t4] (y4) {1998};\n  \\node[year, below=of t5] (y5) {2012};\n  \\node[year, below=of t6] (y6) {2017};\n\n  % Events alternate above the axis at two heights so labels never collide.\n  \\node[event, above=of t1] (e1) {Artificial neuron};\n  \\node[event, above=1.6cm of t2] (e2) {Perceptron};\n  \\node[event, above=of t3] (e3) {Back-propagation};\n  \\node[event, above=1.6cm of t4] (e4) {LeNet-5};\n  \\node[event, above=of t5] (e5) {AlexNet};\n  \\node[event, above=1.6cm of t6] (e6) {Transformer};\n\n  \\draw (t2) -- (e2);\n  \\draw (t4) -- (e4);\n  \\draw (t6) -- (e6);\n\\end{tikzpicture}\n"
  },
  "transformer": {
    "meta": {
      "id": "transformer",
      "title": "Transformer block",
      "category": "Neural networks",
      "description": "Encoder block with multi-head attention, add & norm, feed-forward and residual arrows.",
      "tags": [
        "neural network",
        "transformer",
        "attention"
      ]
    },
    "source": "% Transformer encoder block (post-norm), bottom to top,\n% with residual connections around both sub-layers.\n% Libraries: positioning, arrows.meta\n\\tikzset{\n  sublayer/.style={draw, rounded corners=3pt, minimum width=3.6cm, minimum height=0.8cm, font=\\small},\n  attention/.style={sublayer, fill=orange!20},\n  ffn/.style={sublayer, fill=blue!15},\n  norm/.style={sublayer, fill=yellow!25, minimum height=0.6cm},\n  embed/.style={sublayer, fill=red!15},\n  plus/.style={circle, draw, inner sep=1pt, font=\\small},\n  flow/.style={-{Stealth[length=2mm]}},\n  residual/.style={-{Stealth[length=2mm]}, gray}\n}\n\\begin{tikzpicture}[node distance=0.6cm]\n  \\node (inputs) {Inputs};\n  \\node[embed, above=of inputs] (embed) {Input embedding};\n  \\node[plus, above=0.5cm of embed] (pos) {$+$};\n  \\node[left=0.4cm of pos, font=\\small, align=right] (posenc) {Positional\\\\encoding};\n  \\node[attention, above=0.9cm of pos] (mha) {Multi-head attention};\n  \\node[norm, above=of mha] (norm1) {Add \\& norm};\n  \\node[ffn, above=0.9cm of norm1] (ffn) {Feed forward};\n  \\node[norm, above=of ffn] (norm2) {Add \\& norm};\n  \\node[above=of norm2] (out) {Encoder output};\n\n  % Main path\n  \\draw[flow] (inputs) -- (embed);\n  \\draw[flow] (embed) -- (pos);\n  \\draw[flow] (posenc) -- (pos);\n  \\draw[flow] (pos) -- (mha);\n  \\draw[flow] (mha) -- (norm1);\n  \\draw[flow] (norm1) -- (ffn);\n  \\draw[flow] (ffn) -- (norm2);\n  \\draw[flow] (norm2) -- (out);\n\n  % Residual connections branch off the main path and rejoin at Add & norm.\n  \\coordinate[above=0.45cm of pos] (r1);\n  \\coordinate[right=2.4cm of r1] (r1out);\n  \\draw (r1) -- (r1out);\n  \\draw[residual] (r1out) |- (norm1);\n  \\coordinate[above=0.45cm of norm1] (r2);\n  \\coordinate[right=2.4cm of r2] (r2out);\n  \\draw (r2) -- (r2out);\n  \\draw[residual] (r2out) |- (norm2);\n\\end{tikzpicture}\n"
  },
  "tree": {
    "meta": {
      "id": "tree",
      "title": "Binary tree",
      "category": "General",
      "description": "A binary search tree laid out with relative positioning.",
      "tags": [
        "tree",
        "graph",
        "data structure"
      ]
    },
    "source": "% Binary search tree, placed with on-grid positioning.\n% Libraries: positioning\n\\tikzset{\n  vertex/.style={circle, draw, fill=blue!10, minimum size=0.8cm, inner sep=0pt},\n  leaf/.style={vertex, fill=green!15}\n}\n\\begin{tikzpicture}[on grid]\n  \\node[vertex] (root) {8};\n  \\node[vertex, below left=1.3cm and 2cm of root] (l) {3};\n  \\node[vertex, below right=1.3cm and 2cm of root] (r) {10};\n  \\node[leaf, below left=1.3cm and 1cm of l] (ll) {1};\n  \\node[vertex, below right=1.3cm and 1cm of l] (lr) {6};\n  \\node[leaf, below right=1.3cm and 1cm of r] (rr) {14};\n  \\node[leaf, below left=1.3cm and 0.6cm of lr] (lrl) {4};\n  \\node[leaf, below right=1.3cm and 0.6cm of lr] (lrr) {7};\n\n  \\draw (root) -- (l);\n  \\draw (root) -- (r);\n  \\draw (l) -- (ll);\n  \\draw (l) -- (lr);\n  \\draw (r) -- (rr);\n  \\draw (lr) -- (lrl);\n  \\draw (lr) -- (lrr);\n\\end{tikzpicture}\n"
  },
  "venn": {
    "meta": {
      "id": "venn",
      "title": "Venn diagram",
      "category": "Maths",
      "description": "Three overlapping sets with labels.",
      "tags": [
        "sets",
        "venn",
        "maths"
      ]
    },
    "source": "% Three-set Venn diagram with translucent fills.\n% Libraries: positioning\n\\tikzset{\n  set/.style={circle, draw, minimum size=3.2cm, fill opacity=0.35, text opacity=1, on grid},\n  set label/.style={font=\\large}\n}\n\\begin{tikzpicture}\n  \\node[set, fill=red!60] (A) {};\n  \\node[set, fill=blue!60, right=1.8cm of A] (B) {};\n  \\node[set, fill=green!60, below right=1.5cm and 0.9cm of A] (C) {};\n\n  \\node[set label, above left=1.1cm and 1cm of A, on grid] (la) {$A$};\n  \\node[set label, above right=1.1cm and 1cm of B, on grid] (lb) {$B$};\n  \\node[set label, below=1.9cm of C, on grid] (lc) {$C$};\n  \\node[below right=0.5cm and 0.9cm of A, on grid] (abc) {$A \\cap B \\cap C$};\n\\end{tikzpicture}\n"
  }
};
