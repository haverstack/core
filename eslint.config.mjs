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
    // One spelling for a borrowed list: see docs/spec.md § Owned and borrowed lists.
    ignores: ['packages/core/src/types/deep-readonly.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "TSTypeOperator[operator='readonly'] > TSArrayType[elementType.type!='TSInferType']:not([elementType.typeName.name=/^[A-Z]$/])",
          message:
            'Write a borrowed list as DeepReadonly<E[]>; `readonly T[]` is for a type parameter T.',
        },
      ],
    },
  },
  prettier,
);
