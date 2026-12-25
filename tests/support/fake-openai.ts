import sharp from "sharp";
import { http, HttpResponse } from "msw";

/** In-process fake of the OpenAI endpoints the panel uses. Tests never call the real API. */
export interface FakeOpenAiState {
  /** Queue of answers for /v1/responses: an object (sent as JSON text) or "invalid" for broken JSON. */
  responses: Array<unknown>;
  flagInput: string[];
  requests: Array<{ path: string; body: Record<string, unknown> }>;
  missingModels: string[];
  imageFails: boolean;
  /** End-to-end runs: answer with a default variant when nothing is queued. */
  defaultWhenEmpty?: boolean;
}

export const openAiState: FakeOpenAiState = { responses: [], flagInput: [], requests: [], missingModels: [], imageFails: false };

export function resetOpenAi(): void {
  openAiState.responses = [];
  openAiState.flagInput = [];
  openAiState.requests = [];
  openAiState.missingModels = [];
  openAiState.imageFails = false;
}

export function variant(overrides: Record<string, unknown> = {}) {
  return {
    hook: "Thand mein garma garam chai!",
    caption: "Hamari masala chai ab naye flavour mein.",
    hashtags: ["chai", "masalachai"],
    callToAction: "Aaj hi aaiye.",
    altText: "A cup of masala chai on a wooden table.",
    imagePrompt: "A steaming cup of masala chai on a wooden table, morning light",
    instagramCaption: "Thand mein garma garam chai!\n\nHamari masala chai ab naye flavour mein.\n\nAaj hi aaiye.\n\n#chai #masalachai",
    facebookCaption: "Thand mein garma garam chai! Hamari masala chai ab naye flavour mein. Aaj hi aaiye.",
    missingFacts: [],
    ...overrides,
  };
}

const API = "https://api.openai.com/v1";

function responseBody(text: string) {
  return {
    id: "resp_test",
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    model: "test",
    output: [{ type: "message", id: "msg_test", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] }],
    usage: { input_tokens: 120, output_tokens: 80, total_tokens: 200 },
  };
}

export const openAiHandlers = [
  http.post(`${API}/responses`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    openAiState.requests.push({ path: "responses", body });
    if (request.headers.get("authorization") !== "Bearer sk-test-key") return HttpResponse.json({ error: { message: "Incorrect API key" } }, { status: 401 });
    const next = openAiState.responses.shift() ?? (openAiState.defaultWhenEmpty ? { variants: [variant(), variant({ hook: "Second idea" })] } : undefined);
    if (next === undefined) return HttpResponse.json({ error: { message: "No fake answer queued" } }, { status: 500 });
    return HttpResponse.json(responseBody(next === "invalid" ? "{not json" : JSON.stringify(next)));
  }),
  http.post(`${API}/moderations`, async ({ request }) => {
    const body = (await request.json()) as { input: string[] };
    openAiState.requests.push({ path: "moderations", body });
    const inputs = Array.isArray(body.input) ? body.input : [String(body.input)];
    return HttpResponse.json({
      id: "modr_test",
      model: "omni-moderation-latest",
      results: inputs.map((text) => {
        const flagged = openAiState.flagInput.some((w) => text.toLowerCase().includes(w));
        return { flagged, categories: { violence: flagged, harassment: false }, category_scores: { violence: flagged ? 0.99 : 0.001, harassment: 0 } };
      }),
    });
  }),
  http.post(`${API}/images/generations`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>;
    openAiState.requests.push({ path: "images", body });
    if (openAiState.imageFails) return HttpResponse.json({ error: { message: "server error" } }, { status: 500 });
    const png = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#d97706" } }).png().toBuffer();
    return HttpResponse.json({ created: 1, data: [{ b64_json: png.toString("base64") }] });
  }),
  http.get(`${API}/models/:id`, ({ params }) => {
    const id = String(params.id);
    if (openAiState.missingModels.includes(id)) return HttpResponse.json({ error: { message: "The model does not exist" } }, { status: 404 });
    return HttpResponse.json({ id, object: "model", created: 1, owned_by: "openai" });
  }),
];
