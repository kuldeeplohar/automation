/** Runs once when the server starts: fail fast on bad configuration. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { getEnv } = await import("@/shared/env");
  getEnv();
  // End-to-end tests only (never in production): fake Meta and OpenAI.
  if (process.env.E2E_MOCKS === "1" && process.env.NODE_ENV !== "production") {
    const { startExternalMocks } = await import("../e2e/mocks");
    startExternalMocks();
  }
}
