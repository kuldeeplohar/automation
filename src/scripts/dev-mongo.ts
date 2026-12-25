import os from "node:os";
import path from "node:path";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";

/**
 * Development only: a single-node MongoDB replica set on 127.0.0.1:27018 with
 * data kept outside the project (default ~/.automation-dev-mongo, or DEV_MONGO_DBPATH),
 * so the Next.js file watcher does not rebuild on every database write.
 * For machines without Docker or a local MongoDB.
 * Uses the same mongod binary as the test suite.
 *
 *   npm run db:dev
 *   MONGODB_URI=mongodb://127.0.0.1:27018/automation?replicaSet=rs0
 *
 * The first run creates and initiates the replica set; later runs restart the
 * same mongod with --replSet and keep the existing configuration and data.
 */
const port = Number(process.env.DEV_MONGO_PORT ?? 27018);
const dbPath = process.env.DEV_MONGO_DBPATH ?? path.join(os.homedir(), ".automation-dev-mongo");
const marker = path.join(dbPath, ".initialized");

async function main() {
  mkdirSync(dbPath, { recursive: true });
  let stop: () => Promise<unknown>;

  if (existsSync(marker)) {
    const server = await MongoMemoryServer.create({
      instance: { port, dbPath, ip: "127.0.0.1", replSet: "rs0", storageEngine: "wiredTiger", launchTimeout: 120_000 },
    });
    stop = () => server.stop({ doCleanup: false, force: false });
  } else {
    const replSet = await MongoMemoryReplSet.create({
      replSet: { name: "rs0", count: 1, storageEngine: "wiredTiger", ip: "127.0.0.1" },
      instanceOpts: [{ port, dbPath, launchTimeout: 120_000 }],
    });
    await replSet.waitUntilRunning();
    writeFileSync(marker, new Date().toISOString());
    stop = () => replSet.stop({ doCleanup: false, force: false });
  }

  console.log(`Dev MongoDB replica set ready: mongodb://127.0.0.1:${port}/automation?replicaSet=rs0`);
  const shutdown = async () => {
    await stop();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
