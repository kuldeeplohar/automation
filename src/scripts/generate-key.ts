import { randomBytes } from "node:crypto";

// Prints a new 32-byte key for ENCRYPTION_KEYS. Pass the version number: `npm run keys:generate -- 2`
const version = Number(process.argv[2] ?? "1");
if (!Number.isInteger(version) || version < 1) {
  console.error("Version must be a positive integer");
  process.exit(1);
}
console.log(`v${version}:${randomBytes(32).toString("base64")}`);
