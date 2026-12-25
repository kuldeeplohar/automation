import mongoose, { type ClientSession } from "mongoose";
import type { TxContext, TxOptions, UnitOfWork } from "./unit-of-work";

export class MongoUnitOfWork implements UnitOfWork {
  async run<T>(work: (tx: TxContext) => Promise<T>): Promise<T> {
    const session = await mongoose.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await work({ kind: "tx", handle: session });
        },
        { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } },
      );
      return result;
    } finally {
      await session.endSession();
    }
  }
}

/** For repositories: `{ session }` options from an optional TxContext. */
export function sessionOpts(opts?: TxOptions): { session?: ClientSession } {
  return opts?.tx ? { session: opts.tx.handle as ClientSession } : {};
}
