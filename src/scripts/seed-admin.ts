import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { argon2PasswordHasher } from "@/shared/crypto/password";
import { connectDb, disconnectDb } from "@/shared/db/connection";
import { MongoUnitOfWork } from "@/shared/db/mongo-unit-of-work";
import { emailSchema, nameSchema, newPasswordSchema } from "@/modules/auth/schemas/auth.schemas";
import { MongoAuditLogRepository } from "@/modules/audit/repositories/audit-log.mongo.repository";
import { MongoPlanRepository } from "@/modules/plans/repositories/plan.mongo.repository";
import { MongoUserRepository } from "@/modules/users/repositories/user.mongo.repository";
import { MongoWorkspaceRepository } from "@/modules/users/repositories/workspace.mongo.repository";

/**
 * Creates the first admin. The only way an ADMIN account is created.
 *
 *   npm run seed:admin -- --email admin@example.com --name "Admin"
 *
 * The password is read from the ADMIN_PASSWORD env variable, or asked for
 * interactively without echo. It is never accepted as a CLI argument
 * (arguments end up in shell history).
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function askHidden(prompt: string): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const pending = rl.question(prompt);
  muted = true;
  const answer = await pending;
  rl.close();
  process.stdout.write("\n");
  return answer;
}

async function main() {
  const email = emailSchema.parse(arg("email") ?? "");
  const name = nameSchema.parse(arg("name") ?? "Admin");
  const password = newPasswordSchema.parse(process.env.ADMIN_PASSWORD ?? (await askHidden("Admin password (min 10 chars): ")));

  await connectDb();
  const users = new MongoUserRepository();
  const workspaces = new MongoWorkspaceRepository();
  const plans = new MongoPlanRepository();
  const audit = new MongoAuditLogRepository();

  if (await users.findByEmail(email)) throw new Error("A user with this email already exists.");
  const plan = await plans.findDefault();
  if (!plan) throw new Error("No default plan. Run `npm run db:migrate` first.");

  const passwordHash = await argon2PasswordHasher.hash(password);
  const user = await new MongoUnitOfWork().run(async (tx) => {
    const created = await users.create({ email, name, passwordHash, role: "ADMIN", emailVerifiedAt: new Date() }, { tx });
    const ws = await workspaces.create({ ownerId: created.id, name: `${name}'s workspace`, planId: plan.id }, { tx });
    await audit.record(
      { actorId: null, workspaceId: ws.id, action: "admin.seeded", target: { type: "user", id: created.id }, ip: "cli", metadata: {} },
      { tx },
    );
    return created;
  });
  console.log(`Admin created: ${user.email}`);
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectDb());
