import { inject } from "vitest";

(process.env as Record<string, string>).NODE_ENV = "test";
process.env.APP_URL = "http://localhost:3000";
process.env.ENCRYPTION_KEYS = `v1:${Buffer.alloc(32, 1).toString("base64")},v2:${Buffer.alloc(32, 2).toString("base64")}`;
process.env.MONGODB_URI = inject("mongoUri");
process.env.LOG_LEVEL = "silent";
