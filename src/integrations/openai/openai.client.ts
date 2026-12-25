import OpenAI from "openai";

/** Errors from OpenAI mapped to something safe to show and a retry hint. */
export class AiProviderError extends Error {
  constructor(message: string, readonly retryable: boolean, readonly status: number | null = null) {
    super(message);
    this.name = "AiProviderError";
  }
}

export interface StructuredResult {
  json: unknown;
  refusal: string | null;
  usage: { inputTokens: number; outputTokens: number };
}

export interface ModerationResult {
  flagged: boolean;
  categories: string[];
}

export interface AiClient {
  structured(input: { model: string; system: string; user: string; schemaName: string; schema: Record<string, unknown>; maxOutputTokens?: number }): Promise<StructuredResult>;
  moderate(model: string, texts: string[]): Promise<ModerationResult>;
  generateImage(input: { model: string; prompt: string; size: "1024x1024" | "1024x1536" | "1536x1024"; quality: "low" | "medium" | "high" }): Promise<Buffer>;
  checkModel(model: string): Promise<boolean>;
}

function mapError(err: unknown): AiProviderError {
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? null;
    if (status === 401) return new AiProviderError("The OpenAI key is not valid. An admin needs to update it.", false, status);
    if (status === 403) return new AiProviderError("The OpenAI key does not have access to this model.", false, status);
    if (status === 404) return new AiProviderError("The configured AI model was not found. An admin needs to check the model name.", false, status);
    if (status === 429) return new AiProviderError("The AI service is busy or out of credit. Try again in a minute.", true, status);
    if (status === 400) return new AiProviderError("The AI service rejected this request.", false, status);
    if (status && status >= 500) return new AiProviderError("The AI service had a temporary problem. Try again.", true, status);
  }
  if (err instanceof OpenAI.APIConnectionTimeoutError || err instanceof OpenAI.APIConnectionError) {
    return new AiProviderError("Could not reach the AI service. Try again.", true, null);
  }
  return new AiProviderError("The AI service returned an unexpected error.", false, null);
}

/** Official SDK, Responses API with strict structured output. The key never leaves the server. */
export class OpenAiClient implements AiClient {
  private readonly client: OpenAI;

  constructor(apiKey: string, options: { baseURL?: string; timeoutMs?: number } = {}) {
    this.client = new OpenAI({ apiKey, baseURL: options.baseURL, timeout: options.timeoutMs ?? 60_000, maxRetries: 1 });
  }

  async structured(input: { model: string; system: string; user: string; schemaName: string; schema: Record<string, unknown>; maxOutputTokens?: number }): Promise<StructuredResult> {
    try {
      const res = await this.client.responses.create({
        model: input.model,
        input: [
          { role: "system", content: input.system },
          { role: "user", content: input.user },
        ],
        text: { format: { type: "json_schema", name: input.schemaName, schema: input.schema, strict: true } },
        max_output_tokens: input.maxOutputTokens ?? 4000,
      });
      let refusal: string | null = null;
      for (const item of res.output ?? []) {
        if (item.type === "message") for (const part of item.content) if (part.type === "refusal") refusal = part.refusal;
      }
      let json: unknown = null;
      if (!refusal && res.output_text) {
        try {
          json = JSON.parse(res.output_text);
        } catch {
          json = null;
        }
      }
      return { json, refusal, usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 } };
    } catch (err) {
      throw mapError(err);
    }
  }

  async moderate(model: string, texts: string[]): Promise<ModerationResult> {
    const input = texts.map((t) => t.trim()).filter(Boolean);
    if (!input.length) return { flagged: false, categories: [] };
    try {
      const res = await this.client.moderations.create({ model, input });
      const categories = new Set<string>();
      let flagged = false;
      for (const r of res.results) {
        if (r.flagged) flagged = true;
        for (const [k, v] of Object.entries(r.categories ?? {})) if (v) categories.add(k);
      }
      return { flagged, categories: [...categories] };
    } catch (err) {
      throw mapError(err);
    }
  }

  async generateImage(input: { model: string; prompt: string; size: "1024x1024" | "1024x1536" | "1536x1024"; quality: "low" | "medium" | "high" }): Promise<Buffer> {
    try {
      const res = await this.client.images.generate({ model: input.model, prompt: input.prompt, size: input.size, quality: input.quality, n: 1 });
      const b64 = res.data?.[0]?.b64_json;
      if (!b64) throw new AiProviderError("The AI service did not return an image.", true);
      return Buffer.from(b64, "base64");
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      throw mapError(err);
    }
  }

  async checkModel(model: string): Promise<boolean> {
    try {
      await this.client.models.retrieve(model);
      return true;
    } catch (err) {
      const mapped = mapError(err);
      if (mapped.status === 404 || mapped.status === 403) return false;
      throw mapped;
    }
  }
}
