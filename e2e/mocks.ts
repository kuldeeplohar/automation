import { setupServer } from "msw/node";
import { handlers as metaHandlers } from "../tests/support/fake-meta";
import { openAiHandlers, openAiState } from "../tests/support/fake-openai";

/**
 * End-to-end tests only: intercepts outgoing calls to graph.facebook.com and
 * api.openai.com inside the web and worker processes. Refused in production.
 */
export function startExternalMocks(): void {
  if (process.env.NODE_ENV === "production") throw new Error("External mocks are never allowed in production");
  openAiState.defaultWhenEmpty = true;
  const server = setupServer(...metaHandlers, ...openAiHandlers);
  server.listen({ onUnhandledFrame: "bypass" });
  console.log("[e2e] Meta and OpenAI are mocked in this process");
}
