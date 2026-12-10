import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Analytics } from "@/components/analytics";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Anchor: a visual TikZ editor that writes semantic TikZ",
    template: "%s · Anchor",
  },
  description:
    "Draw LaTeX diagrams on a canvas and get clean, semantic TikZ: named nodes, relative positioning, real anchors and shared styles. Free and open source.",
  openGraph: {
    title: "Anchor: Everything is relative. Your TikZ should be too.",
    description:
      "A visual editor for LaTeX diagrams that outputs clean, semantic TikZ. Free and open source.",
    type: "website",
  },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f5ef" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1322" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable} h-full antialiased`}
    >
      {/* Extensions (e.g. ColorZilla) add attributes to <body> before React hydrates. */}
      <body className="min-h-full" suppressHydrationWarning>
        <ThemeProvider>{children}</ThemeProvider>
        {/* Only on Vercel deployments; local previews make no analytics requests. */}
        {process.env.VERCEL === "1" && <Analytics />}
      </body>
    </html>
  );
}
