import { ImageResponse } from "next/og";

export const alt = "Anchor: Everything is relative. Your TikZ should be too.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PAPER = "#f7f5ef";
const INK = "#14213d";
const INK2 = "#3d4763";
const ACCENT = "#e4572e";
const RULE = "#d8d3c5";

/** Built from divs and inline SVG (what next/og's renderer supports). No external fonts are fetched at build time. */
export default function OpengraphImage() {
  const node = (label: string, accent = false) => (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: 150,
        height: 74,
        border: `3px solid ${accent ? ACCENT : INK}`,
        borderRadius: 6,
        background: PAPER,
        fontSize: 30,
        color: INK,
      }}
    >
      {label}
    </div>
  );
  const arrow = (
    <svg width="90" height="20" viewBox="0 0 90 20">
      <line x1="0" y1="10" x2="86" y2="10" stroke={INK} strokeWidth="3" />
      <path d="M74 2 L88 10 L74 18" fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 72,
          background: PAPER,
          backgroundImage: "radial-gradient(rgba(20,33,61,0.12) 1.5px, transparent 1.5px)",
          backgroundSize: "28px 28px",
          color: INK,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="56" height="56" viewBox="0 0 120 120">
            <g fill="none" stroke={INK} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
              <line x1="60" y1="29" x2="60" y2="100" />
              <line x1="43" y1="45" x2="77" y2="45" />
              <path d="M21 68 C 22 98, 98 98, 99 68" />
              <path d="M13 77 L21 67 L29 77" />
              <path d="M91 77 L99 67 L107 77" />
            </g>
            <circle cx="60" cy="19" r="8" fill="none" stroke={ACCENT} strokeWidth="6" />
          </svg>
          <div style={{ fontSize: 40, letterSpacing: -1 }}>Anchor</div>
          <div style={{ marginLeft: "auto", fontSize: 22, color: INK2 }}>free · open source · MIT</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 76, lineHeight: 1.02, letterSpacing: -2, maxWidth: 980 }}>
            Everything is relative. Your TikZ should be too.
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 0 }}>
          {node("Input")}
          {arrow}
          {node("Hidden", true)}
          {arrow}
          {node("Output")}
          <div
            style={{
              marginLeft: 48,
              display: "flex",
              padding: "16px 22px",
              border: `2px solid ${RULE}`,
              borderRadius: 8,
              background: "#fbfaf6",
              fontSize: 24,
              color: INK2,
              fontFamily: "monospace",
            }}
          >
            right=<span style={{ color: ACCENT }}>2.1cm</span>&nbsp;of a
          </div>
        </div>
      </div>
    ),
    size,
  );
}
