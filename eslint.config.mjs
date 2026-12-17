import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Worker runtime data: recordings (.ts is MPEG-TS video here), clips and models.
    "worker/data/**",
    // Generated and git-ignored: the build, local Wrangler state and the Sites runtime profile.
    "dist/**",
    ".wrangler/**",
    ".sites-runtime/**",
  ]),
  {
    rules: {
      // A leading underscore marks a parameter or a destructured value that is left out on purpose, and
      // `{ drop, ...rest }` is how we omit a key from an object.
      "@typescript-eslint/no-unused-vars": ["warn", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        caughtErrorsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        ignoreRestSiblings: true,
      }],
      // Every image here is a thumbnail or background streamed from R2 through our own signed-in API routes, a
      // blob, or a source drawn onto the editor's canvas. There is no image optimizer on the Worker for
      // next/image to use, so a plain <img> is the right element.
      "@next/next/no-img-element": "off",
    },
  },
  {
    files: ["components/ui/**/*.{ts,tsx}", "hooks/use-mobile.ts"],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
