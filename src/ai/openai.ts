/** OpenAI adapter (Chat Completions over fetch, browser-direct with the user's key). */
import type { AiProvider, AiRequest } from "./provider";

export function openaiProvider(apiKey: string, model: string): AiProvider {
  return {
    id: "openai",
    label: `OpenAI (${model})`,
    async generate(req: AiRequest): Promise<string> {
      const messages = [
        { role: "system", content: req.system },
        ...req.messages.map((m) => ({
          role: m.role,
          content: [
            ...(m.images ?? []).map((img) => ({ type: "image_url", image_url: { url: `data:${img.mediaType};base64,${img.data}` } })),
            { type: "text", text: m.text },
          ],
        })),
      ];
      let res: Response;
      try {
        res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, messages }),
          signal: req.signal,
        });
      } catch {
        throw new Error("Couldn't reach api.openai.com. Check your connection.");
      }
      if (res.status === 401) throw new Error("OpenAI rejected the API key. Check it in Settings.");
      if (res.status === 429) throw new Error("Rate limited by OpenAI. Wait a moment and try again.");
      if (!res.ok) throw new Error(`OpenAI error ${res.status}`);
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
      return json.choices?.[0]?.message?.content ?? "";
    },
  };
}
