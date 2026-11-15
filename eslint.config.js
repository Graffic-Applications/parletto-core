const js = require("@eslint/js");
const globals = require("globals");
const tseslint = require("typescript-eslint");
const react = require("eslint-plugin-react");
const reactHooks = require("eslint-plugin-react-hooks");
const jsxA11y = require("eslint-plugin-jsx-a11y");
const importPlugin = require("eslint-plugin-import");

module.exports = tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/app/assets/builds/**",
      "**/public/**",
      "**/vendor/**",
      "**/tmp/**",
      "**/log/**",
      "**/coverage/**",
      "**/dist/**",
      "**/build/**",
      // The native shell (docs/mobile.md) is its own package; its pages are
      // plain browser scripts and its ios/ and android/ hold copies of them.
      "mobile/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    settings: {
      react: { version: "detect" },
      "import/resolver": {
        typescript: {
          project: ["./tsconfig.json", "./tsconfig.node.json"],
        },
      },
    },
    plugins: {
      react,
      "react-hooks": reactHooks,
      "jsx-a11y": jsxA11y,
      import: importPlugin,
    },
    rules: {
      // React 17+ JSX transform
      "react/react-in-jsx-scope": "off",

      // Hooks rules
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "off",

      // Keep initial adoption low-friction; tighten later.
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": "warn",
      "@typescript-eslint/no-empty-object-type": "off",

      // Prefer TypeScript unused vars
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],

      // Keep import hygiene reasonable
      "import/order": "off",
      "import/no-duplicates": "warn",
    },
  },
  {
    files: ["**/*.{js,jsx}"],
    rules: {
      // JS files can still exist; avoid TS-only rules bleeding into JS
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: [
      "test/javascript/**/*.{js,jsx,ts,tsx}",
      "**/*.{spec,test}.{js,jsx,ts,tsx}",
    ],
    languageOptions: {
      globals: {
        ...globals.jest,
      },
    },
    rules: {
      // tests often use non-a11y-friendly markup
      "jsx-a11y/no-autofocus": "off",
    },
  }
);
