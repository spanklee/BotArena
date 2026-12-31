import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

const proxy = process.env.BOTARENA_PROXY ?? 'http://127.0.0.1:8787';
const dir = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** `--mode single` packs the whole app into one offline HTML file. */
export default defineConfig(({ mode }) => ({
  root: 'web',
  // Relative URLs, so the build also works under /<repo>/ on GitHub Pages.
  base: './',
  resolve: { alias: { '@core': dir('./core/index.ts') } },
  plugins: [react(), tailwindcss(), ...(mode === 'single' ? [viteSingleFile(), { name: 'no-pwa', transformIndexHtml: { order: 'pre' as const, handler: (h: string) => h.replace(/<!--pwa-->[^]*<!--\/pwa-->\n?/, '') } }] : [])],
  define: { __SINGLE__: JSON.stringify(mode === 'single') },
  publicDir: mode === 'single' ? false : 'public',
  build: { outDir: mode === 'single' ? '../dist-single' : '../dist', emptyOutDir: true, assetsInlineLimit: mode === 'single' ? 1e8 : 4096 },
  server: { fs: { allow: [dir('.')] }, proxy: { '/proxy': proxy, '/health': proxy, '/api': proxy } },
}));
