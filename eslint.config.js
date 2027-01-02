import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      "out/**",
      ".remotion/**",
      "studio/dist/**",
      "studio/projects/**",
      "android/assets/**",
      "android/build/**",
      // Local delivery bundles and one-off generation scripts are not repo source.
      "breezekeys-20s/**",
      "breezekeys-recut-20s/**",
      "https-24s-delivery/**",
      "https-24s-final/**",
      "https-24s-segment/**",
      "https-delivery/**",
      "nine-dots-18s/**",
      "precise-4l-24s/**",
      "scripts/make-bgm-breezekeys-orchestral.mjs",
      "scripts/make-breezekeys-20s.ts",
      "scripts/make-https-24s-voice.ts",
      "scripts/studio-render-breezekeys.ts",
      "scripts/studio-render-https24.ts",
      "scripts/studio-render-nine-dots.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        process: "readonly",
        console: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        __dirname: "readonly",
      },
    },
    rules: {
      "no-undef": "off",
      "no-restricted-syntax": [
        "error",
        {
          selector: "MemberExpression[object.name='Math'][property.name='random']",
          message: "渲染必须确定性：禁止 Math.random，请用固定数据或带 seed 的随机。",
        },
        {
          selector: "MemberExpression[object.name='Date'][property.name='now']",
          message: "渲染必须确定性：禁止 Date.now。",
        },
      ],
    },
  },
  {
    files: ["tests/**/*.ts"],
    rules: {
      "no-new-func": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // Device capture scripts measure real wall-clock playback offsets; they
    // never run inside the Remotion renderer, so wall-clock timing is legitimate.
    files: ["scripts/device-check.ts", "scripts/device-cover-check.ts"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
  {
    // Studio UI + local server are not part of the deterministic renderer.
    files: ["studio/**/*.ts", "studio/**/*.tsx"],
    rules: {
      "no-restricted-syntax": "off",
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
);
