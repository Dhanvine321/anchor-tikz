"use client";
import { Analytics as VercelAnalytics } from "@vercel/analytics/react";

/**
 * Cookie-free, privacy-friendly page analytics (Vercel Web Analytics).
 * Opt out: Do-Not-Track / Global Privacy Control, or
 * localStorage.setItem("anchor:no-analytics", "1"). Editor URLs are reduced to
 * the path, so diagram contents in the #hash never leave the browser.
 */
export function Analytics() {
  return (
    <VercelAnalytics
      beforeSend={(event) => {
        try {
          const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
          if (nav.doNotTrack === "1" || nav.globalPrivacyControl) return null;
          if (localStorage.getItem("anchor:no-analytics") === "1") return null;
        } catch {
          /* storage blocked: still send the anonymous page view */
        }
        const url = new URL(event.url);
        return { ...event, url: `${url.origin}${url.pathname}` };
      }}
    />
  );
}
