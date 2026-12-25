import { buildServices } from "@/server/composition";
import { connectDb, disconnectDb } from "@/shared/db/connection";

/** Runs the Meta connection health check once (the worker also runs it daily). */
async function main() {
  await connectDb();
  const totals = await buildServices().services.health.runDue();
  console.log(`Health check: ${JSON.stringify(totals)}`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
