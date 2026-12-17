import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { ParsedDraft } from "./prompt";

/**
 * Where AI drafts come from. A provider turns a prompt into text; it never
 * touches the database and its answer is fact-checked and saved unpublished.
 *
 * Configuration (environment):
 *   EDITORIAL_AI_PROVIDER  "anthropic" (default when a key is set), "mock", or "off"
 *   ANTHROPIC_API_KEY      credentials for the Anthropic API
 *   EDITORIAL_AI_MODEL     the model to use — required; nothing is assumed
 */

export interface GenerateRequest {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  /** For the mock: what a faithful model would write. */
  fallback?: ParsedDraft;
}
export interface GenerateResult {
  text: string;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}
export interface DraftProvider {
  name: string;
  generate(req: GenerateRequest): Promise<GenerateResult>;
}

export class ProviderError extends Error {}

export function providerStatus(): { available: boolean; name: string; reason?: string } {
  const choice = (process.env.EDITORIAL_AI_PROVIDER ?? "").toLowerCase();
  if (choice === "off") return { available: false, name: "off", reason: "AI drafting is switched off (EDITORIAL_AI_PROVIDER=off)." };
  if (choice === "mock") return { available: true, name: "mock" };
  if (!process.env.ANTHROPIC_API_KEY) return { available: false, name: "anthropic", reason: "No ANTHROPIC_API_KEY is configured. The template drafter is still available." };
  if (!process.env.EDITORIAL_AI_MODEL) return { available: false, name: "anthropic", reason: "EDITORIAL_AI_MODEL is not set. Choose the model in the environment." };
  return { available: true, name: "anthropic" };
}

export function getProvider(): DraftProvider {
  const st = providerStatus();
  if (!st.available) throw new ProviderError(st.reason ?? "AI drafting is not configured.");
  return st.name === "mock" ? mockProvider : anthropicProvider();
}

/**
 * Test double: answers with the faithful draft it is handed (the template
 * draft), so the whole pipeline — prompt, parse, fact check, save — runs
 * without network access.
 */
export const mockProvider: DraftProvider = {
  name: "mock",
  async generate(req) {
    const d = req.fallback ?? { sections: {}, limitations: [] };
    return { text: JSON.stringify({ ...d.sections, limitations: d.limitations }), model: "mock" };
  },
};

function anthropicProvider(): DraftProvider {
  const model = process.env.EDITORIAL_AI_MODEL!;
  const client = new Anthropic();
  return {
    name: "anthropic",
    async generate(req) {
      try {
        const res = await client.messages.create({
          model,
          max_tokens: 16000,
          system: req.system,
          messages: [{ role: "user", content: req.user }],
          output_config: { format: { type: "json_schema", schema: req.schema } },
        });
        if (res.stop_reason === "refusal") throw new ProviderError("The model declined to write this draft.");
        if (res.stop_reason === "max_tokens") throw new ProviderError("The draft was cut off before it finished. Try a narrower brief.");
        const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
        return { text, model: res.model, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
      } catch (e) {
        if (e instanceof ProviderError) throw e;
        if (e instanceof Anthropic.AuthenticationError) throw new ProviderError("The AI service rejected the API key.");
        if (e instanceof Anthropic.RateLimitError) throw new ProviderError("The AI service is rate-limiting requests. Try again shortly.");
        if (e instanceof Anthropic.BadRequestError) throw new ProviderError(`The AI service refused the request: ${e.message}`);
        if (e instanceof Anthropic.APIError) throw new ProviderError(`The AI service returned an error (${e.status ?? "no status"}).`);
        throw new ProviderError("Could not reach the AI service.");
      }
    },
  };
}
