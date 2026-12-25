import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server";

/**
 * Starts everything the end-to-end tests need: an in-memory MongoDB replica
 * set, migrations, the web app on port 3100 and the worker, all with Meta and
 * OpenAI mocked. Playwright runs this as its webServer.
 */
const PORT = 3100;

async function main() {
  const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: "wiredTiger" }, instanceOpts: [{ launchTimeout: 120_000 }] });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: "development",
    APP_URL: `http://localhost:${PORT}`,
    MONGODB_URI: mongo.getUri("automation_e2e"),
    ENCRYPTION_KEYS: `v1:${randomBytes(32).toString("base64")}`,
    MAIL_DEV_OUTBOX: "true",
    OPENAI_API_KEY: "sk-test-key",
    DEV_MEDIA_DIR: mkdtempSync(path.join(os.tmpdir(), "e2e-media-")),
    E2E_MOCKS: "1",
    NEXT_DIST_DIR: ".next-e2e",
    NEXT_TSCONFIG: "tsconfig.e2e.json",
    LOG_LEVEL: "warn",
  };
  const children: ChildProcess[] = [];
  const run = (cmd: string, args: string[]) => {
    const child = spawn(cmd, args, { env, stdio: "inherit", shell: process.platform === "win32" });
    children.push(child);
    return child;
  };
  await new Promise<void>((resolve, reject) => run("npx", ["tsx", "src/scripts/migrate.ts"]).on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`migrate exited ${code}`)))));
  run("npx", ["next", "dev", "--port", String(PORT)]);
  run("npx", ["tsx", "src/worker/index.ts"]);

  const stop = async () => {
    for (const c of children) c.kill();
    await mongo.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void stop());
  process.on("SIGTERM", () => void stop());
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
