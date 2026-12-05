"use client";
/**
 * Pure SVG rendering of Scene items, in world units (pt) with y flipped
 * (TikZ y points up, SVG y points down). Items are memoised so a drag only
 * re-renders what actually changed.
 */
import { memo } from "react";
import { cmdsToSvg } from "@/core/layout/geometry";
import { tipDims } from "@/core/layout/layout";
import type { Pt, SceneNode, ScenePath, SceneTip } from "@/core/layout/scene";
import type { RenderStyle } from "@/core/layout/style";
import { labelHtml } from "../label";

export const flip = (p: Pt): Pt => ({ x: p.x, y: -p.y });

function strokeProps(st: RenderStyle, kind: "node" | "path") {
  const drawn = st.draw;
  return {
    stroke: drawn ? st.stroke : "none",
    strokeWidth: st.lineWidth,
    strokeDasharray: st.dash?.join(" "),
    strokeOpacity: st.drawOpacity * st.opacity,
    fill: st.fillOn ? st.fill : kind === "node" ? "transparent" : "none",
    fillOpacity: st.fillOn ? st.fillOpacity * st.opacity : 0,
    strokeLinejoin: "miter" as const,
    strokeMiterlimit: 10,
  };
}

export const NodeView = memo(function NodeView({ n }: { n: SceneNode }) {
  const st = n.style;
  const c = flip(n.center);
  const props = strokeProps(st, "node");
  let shape: React.ReactNode = null;
  if (n.shape === "rectangle") {
    shape = <rect x={c.x - n.hw} y={c.y - n.hh} width={2 * n.hw} height={2 * n.hh} rx={st.roundedCorners || undefined} {...props} />;
  } else if (n.shape === "circle") {
    shape = <circle cx={c.x} cy={c.y} r={n.hw} {...props} />;
  } else if (n.shape === "ellipse") {
    shape = <ellipse cx={c.x} cy={c.y} rx={n.hw} ry={n.hh} {...props} />;
  } else if (n.shape === "diamond") {
    shape = <polygon points={`${c.x},${c.y - n.hh} ${c.x + n.hw},${c.y} ${c.x},${c.y + n.hh} ${c.x - n.hw},${c.y}`} {...props} />;
  }
  const hasText = n.text.trim().length > 0 && n.shape !== "coordinate";
  const w = Math.max(2 * n.hw, n.textBox.width + 6);
  const h = Math.max(2 * n.hh, n.textBox.height + n.textBox.depth + 6);
  return (
    <g transform={n.rotate ? `rotate(${-n.rotate} ${c.x} ${c.y})` : undefined}>
      {shape}
      {hasText && (
        <foreignObject x={c.x - w / 2} y={c.y - h / 2} width={w} height={h} style={{ overflow: "visible", pointerEvents: "none" }}>
          <div
            className="anchor-label"
            style={{
              width: w,
              height: h,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: `${st.fontSize}px`,
              color: st.textColor,
              opacity: st.opacity,
              textAlign: st.align ?? "center",
              whiteSpace: st.textWidth ? "normal" : "nowrap",
            }}
            // KaTeX output with trust:false — no user HTML reaches the DOM.
            dangerouslySetInnerHTML={{ __html: labelHtml(n.text, st, st.align) }}
          />
        </foreignObject>
      )}
    </g>
  );
});

export function tipPath(t: SceneTip): { d: string; filled: boolean } {
  const { length: L, width: W } = tipDims(t.spec, t.lineWidth);
  const open = !!t.spec.open;
  switch (t.spec.kind) {
    case "stealth": {
      const inset = 0.325 * L;
      return { d: `M0 0L${-L} ${W / 2}L${-L + inset} 0L${-L} ${-W / 2}Z`, filled: !open };
    }
    case "latex":
      return { d: `M0 0Q${-L * 0.45} ${W * 0.12} ${-L} ${W / 2}L${-L} ${-W / 2}Q${-L * 0.45} ${-W * 0.12} 0 0Z`, filled: !open };
    case "triangle":
      return { d: `M0 0L${-L} ${W / 2}L${-L} ${-W / 2}Z`, filled: !open };
    case "bar":
      return { d: `M0 ${W / 2}L0 ${-W / 2}`, filled: false };
    case "circle": {
      const r = L / 2;
      return { d: `M0 0A${r} ${r} 0 1 0 ${-L} 0A${r} ${r} 0 1 0 0 0Z`, filled: !open };
    }
    default:
      return { d: `M${-L} ${W / 2}Q${-L * 0.25} ${W * 0.08} 0 0Q${-L * 0.25} ${-W * 0.08} ${-L} ${-W / 2}`, filled: false };
  }
}

export const PathView = memo(function PathView({ p }: { p: ScenePath }) {
  const st = p.style;
  const d = cmdsToSvg(p.cmds, flip);
  const props = strokeProps(st, "path");
  return (
    <g>
      {st.double && st.draw ? (
        <>
          <path d={d} {...props} strokeWidth={st.lineWidth * 3} />
          <path d={d} fill="none" stroke="#ffffff" strokeWidth={st.lineWidth} />
        </>
      ) : (
        <path d={d} {...props} strokeLinecap="butt" />
      )}
      {st.draw &&
        p.tips.map((t, i) => {
          const tp = tipPath(t);
          const at = flip(t.at);
          return (
            <path
              key={i}
              d={tp.d}
              transform={`translate(${at.x} ${at.y}) rotate(${(-t.angle * 180) / Math.PI})`}
              fill={tp.filled ? st.stroke : "none"}
              stroke={st.stroke}
              strokeWidth={t.lineWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={st.drawOpacity * st.opacity}
            />
          );
        })}
    </g>
  );
});
