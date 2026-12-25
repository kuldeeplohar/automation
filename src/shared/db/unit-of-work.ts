/**
 * Transaction boundary used by services. Services never see Mongoose: they get
 * an opaque `TxContext` and pass it to repository methods.
 */
export interface TxContext {
  readonly kind: "tx";
  /** Driver-specific handle. Only repositories may look inside. */
  readonly handle: unknown;
}

export interface UnitOfWork {
  run<T>(work: (tx: TxContext) => Promise<T>): Promise<T>;
}

export interface TxOptions {
  tx?: TxContext;
}
