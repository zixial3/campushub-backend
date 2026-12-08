import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'eslint.config.mjs'] },
  ...tseslint.configs.recommendedTypeChecked,
  // OWASP-oriented static analysis (injection sinks, unsafe regexes, child
  // processes, timing attacks, non-literal fs paths).
  security.configs.recommended,
  {
    // Test and CI tooling only: their dynamic keys, file paths and regexes come
    // from repository files and test constants, not from request data, so these
    // three heuristics produce nothing but noise here. Production code in src/
    // keeps every security rule. auto-heal.ts handles model output, but every
    // path it touches is first checked by isEditable() and the allowlist.
    files: [
      '**/__tests__/**/*.ts',
      'src/test/**/*.ts',
      'e2e/**/*.ts',
      '.github/scripts/**/*.ts',
      'playwright.config.ts',
      'playwright.live.config.ts',
    ],
    rules: {
      'security/detect-object-injection': 'off',
      'security/detect-non-literal-fs-filename': 'off',
      'security/detect-non-literal-regexp': 'off',
    },
  },
  {
    files: [
      'src/**/*.ts',
      'shared/**/*.ts',
      '.github/scripts/**/*.ts',
      'e2e/**/*.ts',
      'playwright.config.ts',
      'playwright.live.config.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Mechanical enforcement of the AGENTS.md safety rules.
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-var': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
      'no-throw-literal': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
    },
  },
);
