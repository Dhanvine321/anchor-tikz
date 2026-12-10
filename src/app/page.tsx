import "katex/dist/katex.min.css";
import "@/landing/landing.css";
import { Nav } from "@/landing/nav";
import { Hero } from "@/landing/hero/hero";
import { Problem } from "@/landing/problem";
import { Audience } from "@/landing/audience";
import { Features } from "@/landing/features";
import { TemplatesStrip } from "@/landing/templates-strip";
import { HowItWorks } from "@/landing/how-it-works";
import { Faq } from "@/landing/faq";
import { FinalCta, Footer } from "@/landing/cta-footer";

export const dynamic = "force-static";

export default function Home() {
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-ink px-3 py-2 text-sm text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Problem />
        <Audience />
        <Features />
        <TemplatesStrip />
        <HowItWorks />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
