/**
 * Claude adapter. Runs in the browser with the user's own key
 * (`dangerouslyAllowBrowser` makes the SDK send the direct-browser-access
 * header). That is acceptable here only because the key belongs to the person
 * using the page and never leaves their machine except to api.anthropic.com.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { AiProvider, AiRequest } from "./provider";

export function anthropicProvider(apiKey: string, model: string): AiProvider {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  return {
    id: "anthropic",
    label: `Claude (${model})`,
    async generate(req: AiRequest): Promise<string> {
      const messages: Anthropic.Beta.BetaMessageParam[] = req.messages.map((m) => ({
        role: m.role,
        content: [
          ...(m.images ?? []).map(
            (img): Anthropic.Beta.BetaImageBlockParam => ({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } }),
          ),
          { type: "text" as const, text: m.text },
        ],
      }));
      try {
        // Streaming avoids HTTP timeouts on long generations; we only need the final message.
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: 32000,
            system: req.system,
            messages,
            output_config: { effort: "high" },
            // If a safety classifier declines, the API retries on a fallback model in the same call.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal: req.signal },
        );
        const msg = await stream.finalMessage();
        if (msg.stop_reason === "refusal") throw new Error("The model declined this request. Try rephrasing it.");
        const text = msg.content
          .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
          .map((b) => b.text)
          .join("");
        if (msg.stop_reason === "max_tokens" && !text) throw new Error("The response was cut off before any code was produced.");
        return text;
      } catch (e) {
        if (e instanceof Anthropic.AuthenticationError) throw new Error("Anthropic rejected the API key. Check it in Settings.");
        if (e instanceof Anthropic.PermissionDeniedError) throw new Error("This key doesn't have access to that model.");
        if (e instanceof Anthropic.RateLimitError) throw new Error("Rate limited by Anthropic. Wait a moment and try again.");
        if (e instanceof Anthropic.BadRequestError) throw new Error(`Anthropic: ${e.message}`);
        if (e instanceof Anthropic.APIConnectionError) throw new Error("Couldn't reach api.anthropic.com. Check your connection.");
        if (e instanceof Anthropic.APIError) throw new Error(`Anthropic error ${e.status ?? ""}: ${e.message}`);
        throw e;
      }
    },
  };
}
