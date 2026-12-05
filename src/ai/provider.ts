/**
 * One interface for every model provider (SPEC §7). Keys are supplied by the
 * user, stored only in their browser (IndexedDB), and sent straight from the
 * browser to the provider. There is no Anthropic proxy server.
 */
export type ProviderId = "anthropic" | "openai";

export interface AiImage {
  /** e.g. "image/png" */
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  /** base64 without the data: prefix */
  data: string;
}

export interface AiRequest {
  system: string;
  messages: { role: "user" | "assistant"; text: string; images?: AiImage[] }[];
  signal?: AbortSignal;
}

export interface AiProvider {
  id: ProviderId;
  label: string;
  generate(req: AiRequest): Promise<string>;
}

export interface AiSettings {
  provider: ProviderId;
  anthropicKey?: string;
  openaiKey?: string;
  anthropicModel?: string;
  openaiModel?: string;
}

export const DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-5",
};

export async function getProvider(s: AiSettings): Promise<AiProvider | null> {
  if (s.provider === "anthropic" && s.anthropicKey) {
    const { anthropicProvider } = await import("./anthropic");
    return anthropicProvider(s.anthropicKey, s.anthropicModel || DEFAULT_MODELS.anthropic);
  }
  if (s.provider === "openai" && s.openaiKey) {
    const { openaiProvider } = await import("./openai");
    return openaiProvider(s.openaiKey, s.openaiModel || DEFAULT_MODELS.openai);
  }
  return null;
}
