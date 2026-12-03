import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['esm', 'cjs'],
    dts: true,
    clean: true,
    sourcemap: false,
    target: 'es2022',
  },
  {
    // The command line tool is ESM only; the shebang is kept by tsup.
    entry: ['src/bin.ts'],
    format: ['esm'],
    sourcemap: false,
    target: 'es2022',
  },
]);
