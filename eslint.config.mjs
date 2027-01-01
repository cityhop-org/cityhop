// What `make lint` asks of our code. Prettier decides the layout, so there are no rules about that here.
import js from '@eslint/js';
import importX from 'eslint-plugin-import-x';
import unicorn from 'eslint-plugin-unicorn';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const SHARED = {
  'max-lines': ['error', { max: 1000, skipBlankLines: true, skipComments: true }],
  'import-x/no-duplicates': 'error',
  'no-nested-ternary': 'error',
  eqeqeq: ['error', 'always', { null: 'ignore' }],
  'no-param-reassign': 'error',
  complexity: ['error', 15],
  'max-depth': ['error', 4],
  'unicorn/filename-case': ['error', { case: 'kebabCase' }],
};

export default tseslint.config(
  {
    ignores: [
      'node_modules/',
      'dist/',
      'local/',
      'look/',
      'golden-out/',
      'web/vendor/',
      'web/data/',
      '.venv/',
      '.claude/',
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    files: ['web/src/**/*.ts', 'worker/**/*.ts'],
    extends: [js.configs.recommended, ...tseslint.configs.strictTypeChecked],
    plugins: { 'import-x': importX, unicorn },
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    rules: {
      ...SHARED,
      'no-undef': 'off', // tsc knows better
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-use-before-define': 'off',
      '@typescript-eslint/no-use-before-define': [
        'error',
        { functions: false, classes: true, variables: true, typedefs: true, ignoreTypeReferences: false },
      ],
      // No casts: `as` tells the compiler to stop looking. Give the thing its real type, or check it (web/src/read.ts). `as const` is fine.
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error', // `!` is a cast too
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-expect-error': 'allow-with-description',
          minimumDescriptionLength: 10,
        },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true },
      ],
      '@typescript-eslint/no-unsafe-enum-assignment': 'off', // we have no enums, and looking for them took three quarters of the time
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true, allowBoolean: true }],
    },
  },
  { files: ['web/src/**/*.d.ts'], rules: { 'no-var': 'off' } }, // only `var` makes a name known on globalThis
  {
    files: ['tools/**/*.mjs', 'tests/**/*.mjs', 'eslint.config.mjs'],
    extends: [js.configs.recommended],
    plugins: { 'import-x': importX, unicorn },
    languageOptions: { globals: { ...globals.node, ...globals.browser, ride: 'readonly' } },
    rules: {
      'import-x/no-duplicates': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'unicorn/filename-case': ['error', { case: 'kebabCase' }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
);
