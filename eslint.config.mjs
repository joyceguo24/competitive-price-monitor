import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Module boundaries (design doc 3.3). Cross-module imports use the "@/" alias,
// so these patterns see every one of them.
const modules = (...names) =>
  names.flatMap((name) => [`@/${name}`, `@/${name}/**`, `../**/${name}`, `../**/${name}/**`, `../${name}`, `../${name}/**`]);

const boundary = (files, forbidden, message) => ({
  files,
  rules: {
    "no-restricted-imports": ["error", { patterns: [{ group: forbidden, message }] }],
  },
});

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "no-console": "error",
    },
  },
  boundary(
    ["src/core/**"],
    [
      ...modules("db", "acquire", "extract", "llm", "pipeline", "app", "components", "config", "lib"),
      "../../**",
    ],
    "src/core is pure: it imports nothing from the rest of the app.",
  ),
  boundary(
    ["src/app/**", "src/components/**"],
    modules("acquire", "llm", "pipeline"),
    "The web app never runs acquisition, LLM or pipeline code: it enqueues a job for the worker.",
  ),
  boundary(
    ["src/db/**"],
    modules("acquire", "extract", "llm", "pipeline", "app", "components"),
    "src/db depends only on src/core and src/config.",
  ),
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "drizzle/**",
    "spike/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
