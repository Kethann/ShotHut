import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({ baseDirectory: dirname(fileURLToPath(import.meta.url)) });

const config = [
  // .local-data holds the local database, media and throwaway build snapshots, never source.
  { ignores: [".next/**", "node_modules/**", "android/**", "ios/**", "platforms/android/**", "platforms/ios/**", "platforms/**/node_modules/**", "platforms/**/dist/**", "dist/**", "scripts/**", ".local-data/**", ".models/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  { rules: { "@next/next/no-img-element": "off" } },
  // Node / Electron CommonJS files (platforms/) load modules with require.
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
];

export default config;
