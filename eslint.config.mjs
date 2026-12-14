import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  globalIgnores([
    ".next/**", ".npm-cache/**", ".playwright-browsers/**", "next-env.d.ts",
    "public/ffmpeg/**", "playwright-report/**", "test-results/**", "coverage/**",
  ]),
]);
