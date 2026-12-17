import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import tseslint from 'typescript-eslint';

export default [
  {
    ignores: [
      '.svelte-kit/**',
      'build/**',
      'node_modules/**',
      'test-results/**',
      'playwright-report/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...svelte.configs['flat/recommended'],
  ...svelte.configs['flat/prettier'],
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
      },
    },
    rules: {
      'svelte/valid-compile': 'warn',
      '@typescript-eslint/no-unused-expressions': 'off',
      'no-constant-binary-expression': 'off',
      'svelte/no-restricted-html-elements': [
        'error',
        {
          elements: ['select'],
          message:
            'Pakai $lib/components/ui/Select.svelte (bits-ui). Lihat AGENTS.md: bits-ui lebih dulu.',
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "SvelteElement[name.name='input'] SvelteAttribute[key.name='type'] > SvelteLiteral[value='checkbox']",
          message:
            'Pakai $lib/components/ui/Checkbox.svelte (bits-ui). Lihat AGENTS.md: bits-ui lebih dulu.',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,ts,svelte}'],
    rules: {
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-useless-assignment': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
];
