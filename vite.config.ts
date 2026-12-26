import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [preact(), {
    name: 'service-worker',
    generateBundle() { this.emitFile({ type: 'asset', fileName: 'sw.js', source: readFileSync('src/web/sw.ts', 'utf8') }); },
  }],
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
