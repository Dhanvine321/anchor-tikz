/** OpenAI adapter (Chat Completions over fetch, browser-direct with the user's key). */
import type { AiProvider, AiRequest } from "./provider";

interface Endpoint {
  id: "openai";
  name: string;
  url: string;
  host: string;
}

const OPENAI: Endpoint = { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1/chat/completions", host: "api.openai.com" };

export const openaiProvider = (apiKey: string, model: string) => chatProvider(OPENAI, apiKey, model);

function chatProvider(ep: Endpoint, apiKey: string, model: string): AiProvider {
  return {
    id: ep.id,
    label: `${ep.name} (${model})`,
    async generate(req: AiRequest): Promise<string> {
      const messages = [
        { role: "system", content: req.system },
        ...req.messages.map((m) => ({
          role: m.role,
          content: m.images?.length
            ? [
                ...m.images.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mediaType};base64,${img.data}` } })),
                { type: "text", text: m.text },
              ]
            : m.text,
        })),
      ];
      let res: Response;
      try {
        res = await fetch(ep.url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages }),
          signal: req.signal,
        });
      } catch (e) {
        if ((e as Error).name === "AbortError") throw e;
        throw new Error(`Couldn't reach ${ep.host}. Check your connection.`);
      }
      if (res.status === 401) throw new Error(`${ep.name} rejected the API key. Check it in Settings.`);
      if (res.status === 402) throw new Error(`${ep.name} says the account has insufficient balance.`);
      if (res.status === 429) throw new Error(`Rate limited by ${ep.name}. Wait a moment and try again.`);
      const hasImages = req.messages.some((m) => m.images?.length);
      if (res.status === 400 && hasImages) throw new Error(`${ep.name} rejected the image. "${model}" may not accept images: pick a vision model in Settings, or describe the figure in text.`);
      if (!res.ok) throw new Error(`${ep.name} error ${res.status}`);
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return json.choices?.[0]?.message?.content ?? "";
    },
  };
}
