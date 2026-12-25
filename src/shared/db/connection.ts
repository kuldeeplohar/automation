import mongoose from "mongoose";
import { getEnv } from "../env";
import { logger } from "../logger";

/**
 * One cached Mongoose connection per process (survives Next.js dev reloads).
 * MongoDB must run as a replica set: transactions depend on it.
 */

mongoose.set("strictQuery", true);
mongoose.set("autoIndex", false); // indexes are created by `npm run db:migrate`

interface ConnectionCache {
  promise?: Promise<typeof mongoose>;
}

const globalForDb = globalThis as unknown as { __mongoose?: ConnectionCache };
const cache: ConnectionCache = (globalForDb.__mongoose ??= {});

export async function connectDb(uri: string = getEnv().MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) return mongoose;
  cache.promise ??= mongoose
    .connect(uri, {
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 20,
      retryWrites: true,
    })
    .then((m) => {
      logger.info({ host: m.connection.host, db: m.connection.name }, "MongoDB connected");
      return m;
    })
    .catch((err: unknown) => {
      cache.promise = undefined;
      throw err;
    });
  return cache.promise;
}

export async function disconnectDb(): Promise<void> {
  cache.promise = undefined;
  await mongoose.disconnect();
}

export async function pingDb(): Promise<boolean> {
  try {
    await connectDb();
    const admin = mongoose.connection.db?.admin();
    if (!admin) return false;
    const res = await admin.ping();
    return res.ok === 1;
  } catch {
    return false;
  }
}
