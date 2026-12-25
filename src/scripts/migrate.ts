import { connectDb, disconnectDb } from "@/shared/db/connection";
import { runMigrations } from "@/server/migrations";

async function main() {
  await connectDb();
  const ran = await runMigrations((msg) => console.log(`  ${msg}`));
  console.log(ran.length ? `Applied ${ran.length} migration(s).` : "Database is up to date.");
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
