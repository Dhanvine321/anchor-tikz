"use client";
import dynamic from "next/dynamic";

// The editor is client-only (canvas measurement, IndexedDB, CodeMirror) and
// code-split away from the landing page.
const EditorApp = dynamic(() => import("@/editor/EditorApp"), {
  ssr: false,
  loading: () => (
    <div className="paper-grid flex h-dvh items-center justify-center bg-paper font-mono text-sm text-muted">Loading editor…</div>
  ),
});

export function EditorLoader() {
  return <EditorApp />;
}
