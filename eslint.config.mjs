import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

/*
 * Import boundaries (repository pattern):
 *   Route/Action -> Service -> Repository interface -> Mongoose repository
 * Mongoose may only be imported by `*.model.ts`, `*.mongo.repository.ts`,
 * `src/shared/db`, the composition root, migrations and scripts.
 */

const DB = [
  { group: ["mongoose", "mongoose/*", "mongodb", "mongodb/*"], message: "Mongoose is only used inside repositories (*.mongo.repository.ts / *.model.ts)." },
  { group: ["**/*.mongo.repository", "**/*.model"], message: "Depend on the repository interface; concrete repositories are wired in src/server/container.ts." },
];
const NO_FRAMEWORK = [
  { group: ["next", "next/*", "react", "react-dom", "@/app/*", "@/server/*"], message: "Domain, schema, service and repository code must not depend on Next.js, React or the app layer." },
];
const NO_UPWARD = [
  { group: ["@/modules/*", "@/server/*", "@/app/*"], message: "shared/ and integrations/ must not depend on modules, server or app code." },
];
const COMPONENTS = [
  {
    group: ["@/server/*", "@/modules/*/services/*", "@/modules/*/repositories/*", "../services/*", "../repositories/*"],
    message: "Components receive data and Server Actions as props; they never call services or repositories.",
  },
];

const restrict = (...groups) => ({ "no-restricted-imports": ["error", { patterns: groups.flat() }] });

const DB_ALLOWED = [
  "src/**/*.mongo.repository.ts",
  "src/**/*.model.ts",
  "src/shared/db/**",
  "src/server/container.ts",
  "src/server/composition.ts",
  "src/server/models.ts",
  "src/server/migrations/**",
  "src/scripts/**",
  "src/worker/**",
];

const config = [
  { ignores: [".next/**", ".next-e2e/**", "node_modules/**", "next-env.d.ts", "coverage/**", "playwright-report/**", "test-results/**", "dist/**"] },
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "no-eval": "error",
      "no-new-func": "error",
      "no-implied-eval": "error",
    },
  },
  { files: ["src/**/*.{ts,tsx}"], ignores: DB_ALLOWED, rules: restrict(DB) },
  { files: ["src/modules/*/domain/**", "src/modules/*/schemas/**", "src/modules/*/services/**"], rules: restrict(DB, NO_FRAMEWORK) },
  {
    files: ["src/modules/*/repositories/**"],
    ignores: ["src/modules/*/repositories/*.mongo.repository.ts", "src/modules/*/repositories/*.model.ts"],
    rules: restrict(DB, NO_FRAMEWORK),
  },
  { files: ["src/modules/*/repositories/*.mongo.repository.ts", "src/modules/*/repositories/*.model.ts"], rules: restrict(NO_FRAMEWORK) },
  { files: ["src/modules/*/components/**"], rules: restrict(DB, COMPONENTS) },
  {
    files: ["src/shared/**", "src/integrations/**"],
    ignores: ["src/shared/db/**", "src/**/*.mongo.repository.ts", "src/**/*.model.ts"],
    rules: restrict(DB, NO_UPWARD),
  },
  { files: ["src/shared/db/**", "src/shared/**/*.mongo.repository.ts", "src/shared/**/*.model.ts"], rules: restrict(NO_UPWARD) },
  { files: ["tests/**", "**/*.test.ts", "**/*.test.tsx"], rules: { "no-restricted-imports": "off" } },
];

export default config;
