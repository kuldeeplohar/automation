import { Types } from "mongoose";

/** Parse a string id; invalid ids give `null` (treated as "not found"). */
export function toObjectId(id: string | null | undefined): Types.ObjectId | null {
  if (!id || typeof id !== "string" || !/^[a-f\d]{24}$/i.test(id)) return null;
  return new Types.ObjectId(id);
}

export function mustObjectId(id: string): Types.ObjectId {
  const oid = toObjectId(id);
  if (!oid) throw new Error("Invalid id");
  return oid;
}

export function idString(value: unknown): string {
  return String(value);
}

export function newId(): string {
  return new Types.ObjectId().toHexString();
}
