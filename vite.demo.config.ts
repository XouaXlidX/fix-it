import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

const svg = (f: string) => `data:image/svg+xml;base64,${readFileSync(`public/${f}`).toString('base64')}`;

/** Packs script, styles, font and logos into one HTML file that opens with a double click. */
export default defineConfig({
  plugins: [preact(), {
    name: 'one-file', enforce: 'post',
    generateBundle(_, bundle) {
      let js = '', css = '';
      for (const [name, f] of Object.entries(bundle)) {
        if (f.type === 'chunk') js += f.code;
        else if (name.endsWith('.css')) css += String(f.source);
        delete bundle[name];
      }
      js = js.replaceAll('./logo-print.svg', () => svg('logo-print.svg')).replaceAll('./logo.svg', () => svg('logo.svg')).replace(/<(?=\/script|!--)/gi, '\\x3c');
      this.emitFile({ type: 'asset', fileName: 'fixit-demo.html', source: `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>Fix'it Finance démo</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
<body><div id="app"><p style="padding:24px">Chargement de la démonstration…</p></div><script type="module">${js}</script></body></html>` });
    },
  }],
  publicDir: false,
  build: { outDir: 'dist-demo', assetsInlineLimit: 100_000, cssCodeSplit: false, chunkSizeWarningLimit: 4000, rollupOptions: { input: 'src/demo/main.tsx' } },
});
