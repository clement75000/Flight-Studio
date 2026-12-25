// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import globals from 'globals';

/** What each layer must not import. core is pure; the web app only ever sees core. */
const pkg = (/** @type {string} */ name) => `@flight-studio/${name}`;
/** @type {Record<string, string[]>} */
const FORBIDDEN = {
  'packages/core': ['sim', 'media', 'server', 'recorder', 'web'].map(pkg),
  'packages/sim': ['media', 'server', 'recorder', 'web'].map(pkg),
  'packages/media': ['sim', 'server', 'recorder', 'web'].map(pkg),
  'apps/recorder': ['server', 'web'].map(pkg),
  'apps/server': ['web', 'recorder'].map(pkg),
  'apps/web': ['sim', 'media', 'server', 'recorder'].map(pkg),
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      'release/**',
      '**/coverage/**',
      '**/test-results/**',
      '**/playwright-report/**',
      '.data/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_', argsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { considerDefaultExhaustiveForUnions: true },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      'jsx-a11y/media-has-caption': 'off',
      'jsx-a11y/label-has-associated-control': ['error', { depth: 5 }],
    },
  },
  {
    files: ['**/*.{js,mjs}', '**/*.config.ts', 'e2e/**'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: globals.node,
    },
  },
  ...Object.entries(FORBIDDEN).map(([dir, group]) => ({
    files: [`${dir}/**/*.{ts,tsx}`],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group, message: 'Layer boundary: see docs/adr/0001-layers.md.' }] },
      ],
    },
  })),
);
