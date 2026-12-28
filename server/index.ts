import { join } from 'node:path';
import express from 'express';
import { createApp } from './app.ts';

const root = join(import.meta.dirname, '..');
const { env } = process;
const port = Number(env.PORT || 3000), publicUrl = env.PUBLIC_URL || undefined;
if (publicUrl && !/^https?:\/\/[^/]+\/?$/.test(publicUrl)) throw new Error('PUBLIC_URL should look like https://songs.example.com, with nothing after the name.');
const { app, server, close } = createApp({
  dbPath: env.DB_PATH || join(root, 'data/app.db'), publicUrl, inviteCode: env.INVITE_CODE || undefined, version: env.APP_VERSION,
});

if (env.NODE_ENV === 'production') {
  app.use('/assets', express.static(join(root, 'dist/assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  app.use((_req, res, next) => {
    // Checked for a newer version every time, so that updates reach people straight away.
    res.set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy':
      `default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; connect-src 'self'${publicUrl ? ' ' + publicUrl.replace(/\/$/, '').replace(/^http/, 'ws') : ' ws:'}; frame-ancestors 'none'; base-uri 'none'` });
    next();
  });
  app.use(express.static(join(root, 'dist'), { cacheControl: false }));
  app.use((_req, res) => { res.sendFile(join(root, 'dist/index.html'), { cacheControl: false }); });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: join(root, 'vite.config.ts'), appType: 'spa',
    server: { middlewareMode: true, allowedHosts: true, hmr: { server } },
  });
  app.use(vite.middlewares);
}
if (publicUrl && !env.INVITE_CODE) console.warn('Anyone who finds this site can create an account. Set INVITE_CODE to prevent that.');
// With a public address, only the tunnel on this computer needs to reach the app directly.
const host = env.HOST || (publicUrl?.startsWith('https:') ? '127.0.0.1' : undefined);
server.listen(port, host, () => console.log(`Fireslides is running at http://localhost:${port}${publicUrl ? ` and ${publicUrl}` : ''}`));
const quit = () => { close(); process.exit(0); };
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, quit);
process.on('disconnect', quit); // "npm run serve" has gone, however it ended
