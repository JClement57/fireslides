import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/** Writes sw.js, which keeps a copy of the app on the device. Its name for that copy changes with every build. */
const offline = (): Plugin => ({
  name: 'offline', apply: 'build', enforce: 'post',
  generateBundle(_options, bundle) {
    // The PDF reader is large and few need it, so a device keeps it only once it has been used.
    const files = Object.keys(bundle).filter((f) => f.startsWith('assets/') && !/\bpdf\b/.test(f)).map((f) => '/' + f);
    const source = readFileSync(new URL('client/sw.js', import.meta.url), 'utf8');
    const id = createHash('sha256').update(JSON.stringify(files) + source).digest('hex').slice(0, 12);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: source.replace('__ID__', id).replace("['__FILES__']", JSON.stringify(files)) });
  },
});

export default defineConfig({
  root: 'client',
  plugins: [react(), offline()],
  build: { outDir: '../dist', emptyOutDir: true },
});
