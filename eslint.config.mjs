import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // TanStack Table v8 useReactTable() triggers React Compiler's incompatible-library warning
      // even when React Compiler is not enabled.
      'react-hooks/incompatible-library': 'off',
    },
  },
  globalIgnores([
    '.next/**',
    '.vercel/**',
    '.agents/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    'public/models/**',
    'public/sw.js',
  ]),
]);

export default eslintConfig;

