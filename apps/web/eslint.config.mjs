import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['.next/**', '.next-e2e-*/**', 'e2e/results/**', 'playwright-report/**', 'node_modules/**', 'next-env.d.ts'] },
  { files: ['**/*.{ts,tsx}'], extends: [js.configs.recommended, ...tseslint.configs.recommended] },
);
