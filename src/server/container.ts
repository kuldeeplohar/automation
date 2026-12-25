import "server-only";
import { buildServices, type Services } from "./composition";

export { APP_NAME } from "@/shared/app-name";

/**
 * Web process entry to the composition root. Cached per module instance, so
 * a dev reload rebuilds services with the new code (the database connection
 * has its own process-wide cache).
 */
let cached: Services | undefined;

export function container(): Services {
  cached ??= buildServices();
  return cached;
}
