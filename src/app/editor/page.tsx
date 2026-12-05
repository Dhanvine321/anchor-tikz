import type { Metadata } from "next";
import { EditorLoader } from "./loader";

export const metadata: Metadata = {
  title: "Editor",
  description: "Draw TikZ diagrams visually and get clean, semantic code.",
};

export default function EditorPage() {
  return <EditorLoader />;
}
