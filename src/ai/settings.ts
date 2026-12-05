/** AI settings live in IndexedDB only. Never logged, never put in URLs or share links. */
import { del, get, set } from "idb-keyval";
import type { AiSettings } from "./provider";

const KEY = "anchor:ai-settings";

export async function loadAiSettings(): Promise<AiSettings> {
  try {
    return (await get<AiSettings>(KEY)) ?? { provider: "anthropic" };
  } catch {
    return { provider: "anthropic" };
  }
}

export async function saveAiSettings(s: AiSettings): Promise<void> {
  await set(KEY, s);
}

export async function clearAiSettings(): Promise<void> {
  await del(KEY);
}

export function hasKey(s: AiSettings): boolean {
  return s.provider === "anthropic" ? !!s.anthropicKey : !!s.openaiKey;
}
