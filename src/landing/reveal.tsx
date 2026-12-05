"use client";

import { LazyMotion, MotionConfig, domAnimation, m } from "motion/react";
import type { ReactNode } from "react";

/**
 * Scroll-reveal wrapper. LazyMotion + `m` keeps the motion bundle to the small DOM-animation
 * feature set. `reducedMotion="user"` turns off the slide (opacity still fades) for visitors
 * who ask for less motion.
 */
export function Reveal({
  children,
  delay = 0,
  className,
  y = 18,
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  y?: number;
}) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <m.div
          className={className}
          initial={{ opacity: 0, y }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] }}
        >
          {children}
        </m.div>
      </MotionConfig>
    </LazyMotion>
  );
}

/** Reveals code one line at a time, like it is being typed, when scrolled into view. */
export function TypeLines({ lines, className }: { lines: ReactNode[]; className?: string }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user">
        <m.code
          className={className}
          initial="hidden"
          whileInView="shown"
          viewport={{ once: true, margin: "-40px" }}
          variants={{ shown: { transition: { staggerChildren: 0.07 } } }}
        >
          {lines.map((line, i) => (
            <m.span
              key={i}
              className="block"
              variants={{
                hidden: { opacity: 0, x: -6, clipPath: "inset(0 100% 0 0)" },
                shown: { opacity: 1, x: 0, clipPath: "inset(0 0% 0 0)", transition: { duration: 0.35, ease: "easeOut" } },
              }}
            >
              {line}
            </m.span>
          ))}
        </m.code>
      </MotionConfig>
    </LazyMotion>
  );
}
