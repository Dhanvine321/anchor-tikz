/** Site-wide constants. GITHUB_URL is a placeholder until the repo is published. */
export const SITE = {
  name: "Anchor",
  githubUrl: "https://github.com/Dhanvine321/anchor-tikz",
  tagline: "Everything is relative. Your TikZ should be too.",
} as const;

/** Template ids shared by the landing gallery and the editor (/editor?template=<id>). */
export const FEATURED_TEMPLATES = [
  { id: "mlp", title: "MLP" },
  { id: "cnn", title: "CNN block" },
  { id: "transformer", title: "Transformer block" },
  { id: "flowchart", title: "Flowchart" },
  { id: "commutative-square", title: "Commutative square" },
  { id: "free-body", title: "Free-body diagram" },
] as const;
