import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**'] },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // One spelling for a readonly type. See docs/spec.md § Readonly inputs.
    files: ['packages/*/src/**/*.ts'],
    ignores: ['packages/core/src/types/deep-readonly.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'TSTypeOperator[operator="readonly"]:not(:has(TSInferType))',
          message: 'Spell a readonly type DeepReadonly<T>. See docs/spec.md § Readonly inputs.',
        },
        {
          selector: 'TSTypeReference[typeName.name=/^(Readonly|ReadonlyArray)$/]',
          message: 'Spell a readonly type DeepReadonly<T>. See docs/spec.md § Readonly inputs.',
        },
        {
          selector:
            ':matches(TSPropertySignature, TSIndexSignature)[readonly=true], TSMappedType[readonly=true], TSMappedType[readonly="+"]',
          message: 'Spell a readonly type DeepReadonly<T>. See docs/spec.md § Readonly inputs.',
        },
      ],
    },
  },
  prettier,
);
