import { join } from 'node:path';
import express from 'express';
import { createApp } from './app.ts';

const root = join(import.meta.dirname, '..');
const port = Number(process.env.PORT ?? 3000);
const { app, server } = createApp({
  dbPath: process.env.DB_PATH ?? join(root, 'data/app.db'),
  publicUrl: process.env.PUBLIC_URL,
});

if (process.env.NODE_ENV === 'production') {
  app.use('/assets', express.static(join(root, 'dist/assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use(express.static(join(root, 'dist')));
  app.use((_req, res) => { res.sendFile(join(root, 'dist/index.html')); });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(root, 'vite.config.ts'), appType: 'spa',
    server: { middlewareMode: true, allowedHosts: true, hmr: { server } },
  });
  app.use(vite.middlewares);
}
server.listen(port, () => console.log(`Fireslides is running at http://localhost:${port}`));
